import {
  AlertSeverity,
  AlertType,
  LeaveStatus,
  TaskApprovalStatus,
  TaskStatus,
  TimesheetStatus,
} from "@prisma/client";
import {
  calculateUserCapacity,
  formatIsoDate,
  getDefaultWeekRange,
  round2,
  toUtcDate,
  type UserCapacityMetrics,
} from "@/lib/capacity";
import { prisma } from "@/lib/prisma";

const ACTIVE_TASK_STATUSES = new Set<TaskStatus>([
  TaskStatus.TODO,
  TaskStatus.IN_PROGRESS,
  TaskStatus.IN_REVIEW,
  TaskStatus.BLOCKED,
]);

export interface AlertEvalUserInput {
  id: string;
  employeeCode: string;
  name: string;
  managerId: string | null;
  teamLeadIds: string[];
}

export interface AlertEvalTaskInput {
  id: string;
  code: string;
  title: string;
  status: TaskStatus;
  estimatedHours: number;
  dueDate: Date;
  assigneeId: string | null;
  creatorId: string;
  orgUnitLeadId: string | null;
  assigneeManagerId: string | null;
  approvedLoggedHours: number;
}

export interface AlertCandidate {
  type: AlertType;
  severity: AlertSeverity;
  title: string;
  message: string;
  targetUserId: string;
  affectedUserId: string | null;
  taskId: string | null;
}

export function makeAlertDedupeKey(params: {
  type: AlertType;
  targetUserId: string;
  affectedUserId: string | null;
  taskId: string | null;
}): string {
  return `${params.type}|${params.targetUserId}|${params.affectedUserId ?? ""}|${params.taskId ?? ""}`;
}

/**
 * Pure alert evaluator generating deduplicated OVERLOAD, TASK_OVERDUE, and
 * DEADLINE_RISK alert candidates against `existingUnresolvedKeys`.
 */
export function generateAlertCandidates(params: {
  referenceDate: Date;
  users: AlertEvalUserInput[];
  userCapacities: Map<string, UserCapacityMetrics>;
  tasks: AlertEvalTaskInput[];
  existingUnresolvedKeys: Set<string>;
}): AlertCandidate[] {
  const { referenceDate, users, userCapacities, tasks, existingUnresolvedKeys } =
    params;

  const todayUtc = new Date(
    Date.UTC(
      referenceDate.getFullYear(),
      referenceDate.getMonth(),
      referenceDate.getDate()
    )
  );

  const seenKeys = new Set<string>(existingUnresolvedKeys);
  const candidates: AlertCandidate[] = [];

  function pushIfUnique(candidate: AlertCandidate) {
    const key = makeAlertDedupeKey(candidate);
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    candidates.push(candidate);
  }

  // 1. OVERLOAD alerts (> 95% planned or actual utilization; > 110% CRITICAL)
  for (const user of users) {
    const cap = userCapacities.get(user.id);
    if (!cap) continue;

    const peakUtil = Math.max(
      cap.plannedUtilizationPct,
      cap.actualUtilizationPct
    );
    if (peakUtil <= 95) continue;

    const severity =
      peakUtil > 110 ? AlertSeverity.CRITICAL : AlertSeverity.WARNING;

    const recipients = new Set<string>();
    if (user.managerId) recipients.add(user.managerId);
    for (const leadId of user.teamLeadIds) {
      if (leadId) recipients.add(leadId);
    }

    for (const targetUserId of recipients) {
      pushIfUnique({
        type: AlertType.OVERLOAD,
        severity,
        title: `Overload Alert: ${user.name} (${Math.round(peakUtil)}% utilization)`,
        message: `${user.name} (${user.employeeCode}) has ${cap.plannedHours.toFixed(1)}h planned and ${cap.actualHours.toFixed(1)}h actual logged against ${cap.availableHours.toFixed(1)}h available capacity this week.`,
        targetUserId,
        affectedUserId: user.id,
        taskId: null,
      });
    }
  }

  // 2. TASK_OVERDUE & 3. DEADLINE_RISK alerts
  for (const task of tasks) {
    if (!ACTIVE_TASK_STATUSES.has(task.status)) continue;

    const dueUtc = toUtcDate(task.dueDate);
    const hoursUntilDue =
      (dueUtc.getTime() - todayUtc.getTime()) / 3_600_000;

    if (hoursUntilDue < 0) {
      const daysOverdue = Math.max(1, Math.round(Math.abs(hoursUntilDue) / 24));
      const recipients = new Set<string>();
      if (task.orgUnitLeadId) recipients.add(task.orgUnitLeadId);
      if (task.creatorId) recipients.add(task.creatorId);
      if (task.assigneeManagerId) recipients.add(task.assigneeManagerId);

      for (const targetUserId of recipients) {
        pushIfUnique({
          type: AlertType.TASK_OVERDUE,
          severity: AlertSeverity.CRITICAL,
          title: `Task Overdue (${daysOverdue}d): ${task.code} — ${task.title}`,
          message: `Task ${task.code} (${task.status}) was due on ${formatIsoDate(dueUtc)} and remains incomplete.`,
          targetUserId,
          affectedUserId: task.assigneeId,
          taskId: task.id,
        });
      }
      continue;
    }

    // Due within 48h (0 <= hoursUntilDue <= 48) and (< 50% logged OR TODO/BLOCKED)
    const progressRatio =
      task.estimatedHours > 0
        ? task.approvedLoggedHours / task.estimatedHours
        : 0;
    const isLowProgress =
      progressRatio < 0.5 ||
      task.status === TaskStatus.TODO ||
      task.status === TaskStatus.BLOCKED;

    if (hoursUntilDue >= 0 && hoursUntilDue <= 48 && isLowProgress) {
      const recipients = new Set<string>();
      if (task.orgUnitLeadId) recipients.add(task.orgUnitLeadId);
      if (task.creatorId) recipients.add(task.creatorId);

      for (const targetUserId of recipients) {
        pushIfUnique({
          type: AlertType.DEADLINE_RISK,
          severity: AlertSeverity.WARNING,
          title: `Deadline Risk: ${task.code} due ${formatIsoDate(dueUtc)}`,
          message: `Task ${task.code} (${task.status}) is due within ${Math.round(hoursUntilDue)}h with ${round2(task.approvedLoggedHours)}h of ${task.estimatedHours}h logged.`,
          targetUserId,
          affectedUserId: task.assigneeId,
          taskId: task.id,
        });
      }
    }
  }

  return candidates;
}

/**
 * Runs an idempotent alert evaluation scan against PostgreSQL for the current
 * week and open tasks, inserting only non-duplicate unresolved alerts.
 */
export async function evaluateAlerts(referenceDate = new Date()) {
  const { startDate, endDate } = getDefaultWeekRange(referenceDate);

  const [
    users,
    memberships,
    holidays,
    leaves,
    allActiveTasks,
    weekApprovedTimesheets,
    taskApprovedTimesheets,
    existingUnresolved,
  ] = await Promise.all([
    prisma.user.findMany({
      where: { isActive: true },
      select: {
        id: true,
        employeeCode: true,
        name: true,
        systemRole: true,
        designation: true,
        managerId: true,
        dailyCapacityHours: true,
        workingDays: true,
        primaryCentreId: true,
        primaryCentre: { select: { name: true } },
      },
    }),
    prisma.teamMembership.findMany({
      select: {
        userId: true,
        orgUnit: { select: { leadId: true } },
      },
    }),
    prisma.holiday.findMany({
      where: { date: { gte: startDate, lte: endDate } },
      select: { date: true, orgUnitId: true },
    }),
    prisma.leave.findMany({
      where: {
        status: LeaveStatus.APPROVED,
        startDate: { lte: endDate },
        endDate: { gte: startDate },
      },
      select: {
        userId: true,
        startDate: true,
        endDate: true,
        hoursPerDay: true,
        status: true,
      },
    }),
    prisma.task.findMany({
      where: {
        status: { in: Array.from(ACTIVE_TASK_STATUSES) },
        approvalStatus: TaskApprovalStatus.APPROVED,
      },
      select: {
        id: true,
        code: true,
        title: true,
        status: true,
        estimatedHours: true,
        startDate: true,
        dueDate: true,
        assigneeId: true,
        creatorId: true,
        orgUnit: { select: { leadId: true } },
        assignee: { select: { managerId: true } },
        assignees: { select: { userId: true } },
      },
    }),
    prisma.timesheet.findMany({
      where: {
        status: TimesheetStatus.APPROVED,
        workDate: { gte: startDate, lte: endDate },
      },
      select: {
        userId: true,
        workDate: true,
        hoursLogged: true,
        status: true,
      },
    }),
    prisma.timesheet.groupBy({
      by: ["taskId"],
      where: { status: TimesheetStatus.APPROVED },
      _sum: { hoursLogged: true },
    }),
    prisma.alert.findMany({
      where: { isResolved: false },
      select: {
        type: true,
        targetUserId: true,
        affectedUserId: true,
        taskId: true,
      },
    }),
  ]);

  const teamLeadsByUser = new Map<string, Set<string>>();
  for (const m of memberships) {
    if (!m.orgUnit.leadId) continue;
    const set = teamLeadsByUser.get(m.userId) ?? new Set<string>();
    set.add(m.orgUnit.leadId);
    teamLeadsByUser.set(m.userId, set);
  }

  const userCapacities = new Map<string, UserCapacityMetrics>();
  for (const u of users) {
    const cap = calculateUserCapacity({
      user: {
        id: u.id,
        employeeCode: u.employeeCode,
        name: u.name,
        role: u.systemRole,
        designation: u.designation,
        dailyCapacityHours: u.dailyCapacityHours,
        workingDays: u.workingDays,
        primaryCentreId: u.primaryCentreId,
        primaryCentreName: u.primaryCentre?.name ?? null,
      },
      rangeStart: startDate,
      rangeEnd: endDate,
      holidays,
      leaves,
      tasks: allActiveTasks.map((t) => ({
        assigneeId: t.assigneeId,
        assigneeIds:
          t.assignees.length > 0
            ? t.assignees.map((a) => a.userId)
            : t.assigneeId
            ? [t.assigneeId]
            : [],
        estimatedHours: t.estimatedHours,
        startDate: t.startDate,
        dueDate: t.dueDate,
        status: t.status,
      })),
      timesheets: weekApprovedTimesheets,
    });
    userCapacities.set(u.id, cap);
  }

  const loggedByTask = new Map<string, number>(
    taskApprovedTimesheets.map((row) => [row.taskId, row._sum.hoursLogged ?? 0])
  );

  const existingUnresolvedKeys = new Set<string>(
    existingUnresolved.map((a) => makeAlertDedupeKey(a))
  );

  const candidates = generateAlertCandidates({
    referenceDate,
    users: users.map((u) => ({
      id: u.id,
      employeeCode: u.employeeCode,
      name: u.name,
      managerId: u.managerId,
      teamLeadIds: Array.from(teamLeadsByUser.get(u.id) ?? []),
    })),
    userCapacities,
    tasks: allActiveTasks.map((t) => ({
      id: t.id,
      code: t.code,
      title: t.title,
      status: t.status,
      estimatedHours: t.estimatedHours,
      dueDate: t.dueDate,
      assigneeId: t.assigneeId,
      creatorId: t.creatorId,
      orgUnitLeadId: t.orgUnit.leadId,
      assigneeManagerId: t.assignee?.managerId ?? null,
      approvedLoggedHours: loggedByTask.get(t.id) ?? 0,
    })),
    existingUnresolvedKeys,
  });

  if (candidates.length > 0) {
    await prisma.alert.createMany({
      data: candidates,
    });
  }

  return {
    createdCount: candidates.length,
    existingActiveCount: existingUnresolved.length,
    totalActiveCount: existingUnresolved.length + candidates.length,
    byType: {
      OVERLOAD: candidates.filter((c) => c.type === AlertType.OVERLOAD).length,
      TASK_OVERDUE: candidates.filter((c) => c.type === AlertType.TASK_OVERDUE)
        .length,
      DEADLINE_RISK: candidates.filter((c) => c.type === AlertType.DEADLINE_RISK)
        .length,
    },
  };
}
