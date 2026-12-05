import {
  AlertSeverity,
  LeaveStatus,
  SystemRole,
  TaskApprovalStatus,
  TaskStatus,
  TimesheetStatus,
} from "@prisma/client";
import {
  addUtcDays,
  formatIsoDate,
  getDefaultWeekRange,
  getScopedCapacityOverview,
} from "@/lib/capacity";
import { buildOrgTree, type FlatOrgUnit } from "@/lib/org-tree";
import { isAcademicHead, isContributorOnlyRole } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { getAccessibleOrgUnitIds, getAccessibleUserIds } from "@/lib/rbac";
import { getTaskVisibilityWhereForUser } from "@/lib/task-visibility";

export type DashboardPeriod = "week" | "next-week" | "month";

export function resolvePeriodRange(period: DashboardPeriod): {
  startDate: Date;
  endDate: Date;
} {
  const week = getDefaultWeekRange();
  if (period === "next-week") {
    return {
      startDate: addUtcDays(week.startDate, 7),
      endDate: addUtcDays(week.endDate, 7),
    };
  }
  if (period === "month") {
    const now = new Date();
    return {
      startDate: new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1)),
      endDate: new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 0)),
    };
  }
  return week;
}

export async function getExecutiveDashboardData(params: {
  actorUserId: string;
  actorRole: SystemRole;
  period: DashboardPeriod;
  orgUnitId?: string;
}) {
  const { startDate, endDate } = resolvePeriodRange(params.period);

  const [accessibleOrgUnitIds, accessibleUserIds, overview] = await Promise.all([
    getAccessibleOrgUnitIds(params.actorUserId),
    getAccessibleUserIds(params.actorUserId),
    getScopedCapacityOverview({
      actorUserId: params.actorUserId,
      rangeStart: startDate,
      rangeEnd: endDate,
      filterOrgUnitId: params.orgUnitId,
    }),
  ]);

  if (!overview) {
    return null;
  }

  const scopedUserIds = params.orgUnitId
    ? overview.people.map((p) => p.userId)
    : accessibleUserIds;

  const now = new Date();
  const todayUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );

  // If orgUnitId filter is given, expand subtree for task filtering
  const allOrgUnitsRaw = await prisma.orgUnit.findMany({
    where: { id: { in: accessibleOrgUnitIds } },
    include: {
      lead: { select: { name: true } },
      memberships: {
        where: { userId: { in: accessibleUserIds } },
        select: { userId: true },
      },
    },
    orderBy: [{ type: "asc" }, { name: "asc" }],
  });

  let filterSubtreeIds = accessibleOrgUnitIds;
  if (params.orgUnitId) {
    const childrenMap = new Map<string, string[]>();
    for (const u of allOrgUnitsRaw) {
      if (!u.parentId) continue;
      const list = childrenMap.get(u.parentId) ?? [];
      list.push(u.id);
      childrenMap.set(u.parentId, list);
    }
    const set = new Set<string>();
    const q = [params.orgUnitId];
    while (q.length > 0) {
      const cur = q.shift()!;
      if (set.has(cur)) continue;
      set.add(cur);
      for (const c of childrenMap.get(cur) ?? []) {
        if (!set.has(c)) q.push(c);
      }
    }
    filterSubtreeIds = Array.from(set);
  }

  const isContributor = isContributorOnlyRole(params.actorRole);
  const isTopHead = isAcademicHead(params.actorRole);

  const taskVisibilityWhere = await getTaskVisibilityWhereForUser(
    params.actorUserId,
    params.actorRole
  );
  const taskWhere = params.orgUnitId
    ? { AND: [taskVisibilityWhere, { orgUnitId: { in: filterSubtreeIds } }] }
    : taskVisibilityWhere;

  const alertWhere = isTopHead
    ? { isResolved: false }
    : isContributor
      ? {
          isResolved: false,
          OR: [
            { targetUserId: params.actorUserId },
            { affectedUserId: params.actorUserId },
          ],
        }
      : {
          isResolved: false,
          OR: [
            { targetUserId: params.actorUserId },
            { escalatedToUserId: params.actorUserId },
            { affectedUserId: { in: scopedUserIds } },
          ],
        };

  const [
    tasksList,
    pendingLeavesCount,
    pendingTimesheetsCount,
    pendingTaskApprovalsCount,
    unresolvedAlerts,
    skillCount,
    holidayCount,
  ] = await Promise.all([
    prisma.task.findMany({
      where: {
        AND: [
          taskWhere,
          { approvalStatus: TaskApprovalStatus.APPROVED },
        ],
      },
      include: {
        orgUnit: { select: { name: true } },
        assignee: { select: { name: true, employeeCode: true } },
      },
      orderBy: { dueDate: "asc" },
    }),
    prisma.leave.count({
      where: {
        userId: { in: scopedUserIds },
        status: LeaveStatus.PENDING,
      },
    }),
    prisma.timesheet.count({
      where: {
        userId: { in: scopedUserIds },
        status: TimesheetStatus.SUBMITTED,
      },
    }),
    prisma.task.count({
      where: {
        AND: [
          taskWhere,
          { approvalStatus: TaskApprovalStatus.PENDING_APPROVAL },
        ],
      },
    }),
    prisma.alert.findMany({
      where: alertWhere,
      select: { id: true, severity: true, type: true },
    }),
    prisma.skill.count(),
    prisma.holiday.count(),
  ]);

  const activeStatuses = new Set<TaskStatus>([
    TaskStatus.TODO,
    TaskStatus.IN_PROGRESS,
    TaskStatus.IN_REVIEW,
    TaskStatus.BLOCKED,
  ]);
  const activeTasks = tasksList.filter((t) => activeStatuses.has(t.status));
  const overdueTasks = activeTasks.filter(
    (t) => t.dueDate.getTime() < todayUtc.getTime()
  );
  const completedTasks = tasksList.filter(
    (t) => t.status === TaskStatus.COMPLETED
  );

  // Utilization Bands across scoped people
  const underUtilized = overview.people.filter(
    (p) => p.band === "UNDER_UTILIZED"
  ).length;
  const optimal = overview.people.filter((p) => p.band === "OPTIMAL").length;
  const overloaded = overview.people.filter(
    (p) => p.band === "OVERLOADED"
  ).length;

  // Task Status Breakdown
  const statusOrder: TaskStatus[] = [
    TaskStatus.TODO,
    TaskStatus.IN_PROGRESS,
    TaskStatus.IN_REVIEW,
    TaskStatus.BLOCKED,
    TaskStatus.COMPLETED,
  ];
  const taskStatusBreakdown = statusOrder.map((status) => ({
    status,
    count: tasksList.filter((t) => t.status === status).length,
  }));

  // Watchlist: Overloaded people + Overdue / 48h-at-risk tasks
  const watchlist: Array<{
    kind: "OVERLOADED" | "OVERDUE" | "AT_RISK";
    code: string;
    title: string;
    context: string;
    severity: "CRITICAL" | "WARNING";
    metric: string;
    href: string;
  }> = [];

  for (const p of overview.people) {
    if (p.plannedUtilizationPct > 95) {
      watchlist.push({
        kind: "OVERLOADED",
        code: p.employeeCode,
        title: p.name,
        context: p.primaryCentreName ?? "PW-IOI",
        severity: p.plannedUtilizationPct > 110 ? "CRITICAL" : "WARNING",
        metric: `${p.plannedUtilizationPct.toFixed(0)}% (${p.plannedHours.toFixed(1)}h / ${p.availableHours.toFixed(1)}h)`,
        href: "/org",
      });
    }
  }

  for (const t of overdueTasks) {
    watchlist.push({
      kind: "OVERDUE",
      code: t.code,
      title: t.title,
      context: `${t.orgUnit.name} · ${t.assignee?.name ?? "Unassigned"}`,
      severity: "CRITICAL",
      metric: `Due ${formatIsoDate(t.dueDate)}`,
      href: `/tasks/${t.id}`,
    });
  }

  for (const t of activeTasks) {
    const hoursUntilDue =
      (t.dueDate.getTime() - todayUtc.getTime()) / 3_600_000;
    if (
      hoursUntilDue >= 0 &&
      hoursUntilDue <= 48 &&
      (t.status === TaskStatus.TODO || t.status === TaskStatus.BLOCKED)
    ) {
      watchlist.push({
        kind: "AT_RISK",
        code: t.code,
        title: t.title,
        context: `${t.orgUnit.name} · ${t.assignee?.name ?? "Unassigned"}`,
        severity: "WARNING",
        metric: `Due ${formatIsoDate(t.dueDate)} (${t.status})`,
        href: `/tasks/${t.id}`,
      });
    }
  }

  const flatUnits: FlatOrgUnit[] = allOrgUnitsRaw.map((u) => ({
    id: u.id,
    code: u.code,
    name: u.name,
    type: u.type,
    description: u.description,
    parentId: u.parentId,
    leadName: u.lead?.name ?? null,
    memberUserIds: u.memberships.map((m) => m.userId),
  }));

  return {
    period: params.period,
    range: overview.range,
    kpis: {
      availableCapacityHours: overview.summary.availableHours,
      standardHours: overview.summary.standardHours,
      deductionHours:
        overview.summary.holidayHours + overview.summary.approvedLeaveHours,
      plannedHours: overview.summary.plannedHours,
      actualHours: overview.summary.actualHours,
      plannedUtilizationPct: overview.summary.avgUtilizationPct,
      actualUtilizationPct:
        overview.summary.availableHours > 0
          ? Math.round(
              (overview.summary.actualHours / overview.summary.availableHours) *
                1000
            ) / 10
          : overview.summary.actualHours > 0
            ? 100
            : 0,
      activeTasksCount: activeTasks.length,
      overdueTasksCount: overdueTasks.length,
      completedTasksCount: completedTasks.length,
      totalTasksCount: tasksList.length,
      pendingLeavesCount,
      pendingTimesheetsCount,
      pendingTaskApprovalsCount,
      pendingApprovalsTotal:
        pendingLeavesCount + pendingTimesheetsCount + pendingTaskApprovalsCount,
      unresolvedAlertsCount: unresolvedAlerts.length,
      criticalAlertsCount: unresolvedAlerts.filter(
        (a) => a.severity === AlertSeverity.CRITICAL
      ).length,
    },
    utilizationBands: {
      underUtilized,
      optimal,
      overloaded,
      total: overview.people.length,
    },
    teamUtilization: overview.people
      .map((p) => ({
        userId: p.userId,
        employeeCode: p.employeeCode,
        name: p.name,
        role: p.role,
        designation: p.designation,
        primaryCentreName: p.primaryCentreName,
        managerName: p.managerName ?? null,
        availableHours: p.availableHours,
        plannedHours: p.plannedHours,
        actualHours: p.actualHours,
        plannedUtilizationPct: p.plannedUtilizationPct,
        band: p.band,
      }))
      .sort((a, b) => b.plannedUtilizationPct - a.plannedUtilizationPct),
    taskStatusBreakdown,
    watchlist,
    orgTreeRoots: buildOrgTree(flatUnits),
    orgUnits: allOrgUnitsRaw.map((u) => ({
      id: u.id,
      code: u.code,
      name: u.name,
      type: u.type,
    })),
    scopeInfo: {
      accessibleOrgUnitCount: accessibleOrgUnitIds.length,
      accessibleUserCount: accessibleUserIds.length,
      skillCount,
      holidayCount,
    },
  };
}
