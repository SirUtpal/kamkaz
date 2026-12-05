import {
  LeaveStatus,
  TaskApprovalStatus,
  TaskStatus,
  TimesheetStatus,
} from "@prisma/client";
import {
  calculateUserCapacity,
  round2,
  toUtcDate,
  type CapacityHolidayInput,
  type CapacityLeaveInput,
  type CapacityTaskInput,
  type CapacityTimesheetInput,
  type CapacityUserInput,
} from "@/lib/capacity";
import { prisma } from "@/lib/prisma";
import { getAccessibleOrgUnitIds } from "@/lib/rbac";
import { getAssignableUsersForActor } from "@/lib/task-assignment";

export interface RequiredSkillSpec {
  skillId: string;
  skillName?: string;
  minProficiency: number; // 1-5
}

export interface SmartAssignCandidateInput {
  user: CapacityUserInput & {
    requiresManagerApproval?: boolean;
  };
  skills: Array<{
    skillId: string;
    skillName: string;
    proficiency: number;
  }>;
  holidays: CapacityHolidayInput[];
  leaves: CapacityLeaveInput[];
  tasks: CapacityTaskInput[];
  timesheets: CapacityTimesheetInput[];
}

export interface SmartAssignTaskInput {
  estimatedHours: number;
  startDate: Date;
  dueDate: Date;
  requiredSkills: RequiredSkillSpec[];
  referenceDate?: Date;
}

export interface RankedAssignee {
  userId: string;
  employeeCode: string;
  name: string;
  role: string;
  designation: string | null;
  primaryCentreName: string | null;
  compositeScore: number;
  skillScore: number;
  capacityScore: number;
  overdueRiskScore: number;
  availableHoursInWindow: number;
  currentPlannedHours: number;
  freeHoursBefore: number;
  projectedUtilizationPct: number;
  overdueTaskCount: number;
  activeTaskCount: number;
  managerId: string | null;
  managerName: string | null;
  requiresManagerApproval: boolean;
  reasons: string[];
}

const ACTIVE_STATUSES = new Set<TaskStatus>([
  TaskStatus.TODO,
  TaskStatus.IN_PROGRESS,
  TaskStatus.IN_REVIEW,
  TaskStatus.BLOCKED,
]);

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Pure, explainable assignee ranking engine combining:
 * - Skill match (45%)
 * - Available capacity & post-assignment utilization (40%)
 * - Overdue & active workload risk penalty (15%)
 */
export function rankAssigneesForTask(params: {
  candidates: SmartAssignCandidateInput[];
  task: SmartAssignTaskInput;
}): RankedAssignee[] {
  const { candidates, task } = params;
  const ref = task.referenceDate ?? new Date();
  const todayUtc = new Date(
    Date.UTC(ref.getFullYear(), ref.getMonth(), ref.getDate())
  );

  const ranked: RankedAssignee[] = candidates.map((candidate) => {
    const reasons: string[] = [];

    // 1. Skill Match Score (0-100, 45%)
    let skillScore = 70; // neutral fallback when no required skills are specified
    if (task.requiredSkills.length === 0) {
      reasons.push("No specific skills required (neutral 70/100 skill score)");
    } else {
      const skillMap = new Map(
        candidate.skills.map((s) => [s.skillId, s])
      );
      let totalItemScore = 0;

      for (const req of task.requiredSkills) {
        const match = skillMap.get(req.skillId);
        const proficiency = match?.proficiency ?? 0;
        const label = req.skillName ?? match?.skillName ?? req.skillId;

        if (proficiency >= req.minProficiency) {
          totalItemScore += 100;
          reasons.push(
            `${proficiency}/5 in ${label} (meets req ${req.minProficiency}/5)`
          );
        } else if (proficiency > 0) {
          const partial = (proficiency / req.minProficiency) * 75;
          totalItemScore += partial;
          reasons.push(
            `${proficiency}/5 in ${label} (below req ${req.minProficiency}/5)`
          );
        } else {
          reasons.push(`Missing ${label} (req ${req.minProficiency}/5)`);
        }
      }

      skillScore = totalItemScore / task.requiredSkills.length;
    }

    // 2. Available Capacity Score (0-100, 40%)
    const cap = calculateUserCapacity({
      user: candidate.user,
      rangeStart: task.startDate,
      rangeEnd: task.dueDate,
      holidays: candidate.holidays,
      leaves: candidate.leaves,
      tasks: candidate.tasks,
      timesheets: candidate.timesheets,
    });

    const freeHoursBefore = cap.availableHours - cap.plannedHours;
    const projectedPlanned = cap.plannedHours + task.estimatedHours;
    const projectedUtilizationPct =
      cap.availableHours > 0
        ? (projectedPlanned / cap.availableHours) * 100
        : projectedPlanned > 0
          ? 200
          : 0;

    let capacityScore = 0;
    if (cap.availableHours <= 0) {
      capacityScore = 0;
      reasons.push("0.0h available in task window");
    } else if (projectedUtilizationPct <= 85) {
      capacityScore = 100;
      reasons.push(
        `${round2(Math.max(0, freeHoursBefore))}h free in window (proj. ${Math.round(projectedUtilizationPct)}% util)`
      );
    } else if (projectedUtilizationPct <= 95) {
      capacityScore = 85;
      reasons.push(
        `${round2(Math.max(0, freeHoursBefore))}h free in window (optimal ${Math.round(projectedUtilizationPct)}% proj. util)`
      );
    } else if (projectedUtilizationPct <= 100) {
      capacityScore = 60;
      reasons.push(
        `Tight capacity: ${round2(Math.max(0, freeHoursBefore))}h free (proj. ${Math.round(projectedUtilizationPct)}% util)`
      );
    } else {
      capacityScore = clamp(40 - (projectedUtilizationPct - 100) * 1.2, 0, 40);
      reasons.push(
        `Overloaded if assigned: ${Math.round(projectedUtilizationPct)}% projected util`
      );
    }

    // 3. Overdue Risk Penalty (0-100 penalty, 15%)
    const activeTasks = candidate.tasks.filter((t) => {
      const assignees =
        t.assigneeIds && t.assigneeIds.length > 0
          ? t.assigneeIds
          : t.assigneeId
          ? [t.assigneeId]
          : [];
      return assignees.includes(candidate.user.id) && ACTIVE_STATUSES.has(t.status);
    });
    const overdueTaskCount = activeTasks.filter(
      (t) => toUtcDate(t.dueDate).getTime() < todayUtc.getTime()
    ).length;

    const overloadTaskCountPenalty = Math.max(0, activeTasks.length - 3) * 10;
    const overdueRiskScore = clamp(
      overdueTaskCount * 45 + overloadTaskCountPenalty,
      0,
      100
    );

    if (overdueTaskCount > 0) {
      const compositePenalty = Math.round(0.15 * overdueRiskScore);
      reasons.push(
        `${overdueTaskCount} overdue task${overdueTaskCount === 1 ? "" : "s"} (-${compositePenalty} penalty)`
      );
    }

    const rawComposite =
      0.45 * skillScore + 0.4 * capacityScore - 0.15 * overdueRiskScore;
    const compositeScore = Math.round(clamp(rawComposite, 0, 100));

    return {
      userId: candidate.user.id,
      employeeCode: candidate.user.employeeCode,
      name: candidate.user.name,
      role: candidate.user.role,
      designation: candidate.user.designation,
      primaryCentreName: candidate.user.primaryCentreName,
      compositeScore,
      skillScore: Math.round(skillScore),
      capacityScore: Math.round(capacityScore),
      overdueRiskScore: Math.round(overdueRiskScore),
      availableHoursInWindow: cap.availableHours,
      currentPlannedHours: cap.plannedHours,
      freeHoursBefore: round2(freeHoursBefore),
      projectedUtilizationPct: round2(projectedUtilizationPct),
      overdueTaskCount,
      activeTaskCount: activeTasks.length,
      managerId: candidate.user.managerId ?? null,
      managerName: candidate.user.managerName ?? null,
      requiresManagerApproval: Boolean(candidate.user.requiresManagerApproval),
      reasons,
    };
  });

  ranked.sort((a, b) => {
    if (b.compositeScore !== a.compositeScore) {
      return b.compositeScore - a.compositeScore;
    }
    if (a.projectedUtilizationPct !== b.projectedUtilizationPct) {
      return a.projectedUtilizationPct - b.projectedUtilizationPct;
    }
    if (b.skillScore !== a.skillScore) {
      return b.skillScore - a.skillScore;
    }
    return a.employeeCode.localeCompare(b.employeeCode);
  });

  return ranked;
}

/**
 * Prisma-backed helper that loads eligible candidates inside `orgUnitId` (and
 * its accessible descendants) and ranks them for the proposed task.
 */
export async function recommendAssigneesForTask(params: {
  actorUserId: string;
  orgUnitId: string;
  estimatedHours: number;
  startDate: Date;
  dueDate: Date;
  requiredSkills: RequiredSkillSpec[];
}): Promise<RankedAssignee[] | null> {
  const {
    actorUserId,
    orgUnitId,
    estimatedHours,
    startDate,
    dueDate,
    requiredSkills,
  } = params;

  const [accessibleOrgUnitIds, assignableUsers] = await Promise.all([
    getAccessibleOrgUnitIds(actorUserId),
    getAssignableUsersForActor(actorUserId),
  ]);

  if (!accessibleOrgUnitIds.includes(orgUnitId)) {
    return null;
  }

  const assignableSet = new Set(assignableUsers.map((u) => u.id));
  const approvalFlagMap = new Map(
    assignableUsers.map((u) => [u.id, u.requiresManagerApproval])
  );

  const allAccessibleOrgUnits = await prisma.orgUnit.findMany({
    where: { id: { in: accessibleOrgUnitIds } },
    select: { id: true, parentId: true },
  });

  // Collect orgUnitId + all accessible descendants
  const childrenByParent = new Map<string, string[]>();
  for (const unit of allAccessibleOrgUnits) {
    if (!unit.parentId) continue;
    const list = childrenByParent.get(unit.parentId) ?? [];
    list.push(unit.id);
    childrenByParent.set(unit.parentId, list);
  }

  const targetSubtreeIds = new Set<string>();
  const queue = [orgUnitId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (targetSubtreeIds.has(cur)) continue;
    targetSubtreeIds.add(cur);
    for (const child of childrenByParent.get(cur) ?? []) {
      if (!targetSubtreeIds.has(child)) queue.push(child);
    }
  }

  const memberships = await prisma.teamMembership.findMany({
    where: {
      orgUnitId: { in: Array.from(targetSubtreeIds) },
      userId: { in: Array.from(assignableSet) },
    },
    select: { userId: true },
  });

  const unitCandidateIds = Array.from(
    new Set(memberships.map((m) => m.userId))
  );
  const candidateUserIds =
    unitCandidateIds.length > 0
      ? unitCandidateIds
      : assignableUsers.map((u) => u.id);

  if (candidateUserIds.length === 0) return [];

  const start = toUtcDate(startDate);
  const end = toUtcDate(dueDate);

  const [users, userSkills, holidays, leaves, tasks, timesheets, skillMeta] =
    await Promise.all([
      prisma.user.findMany({
        where: { id: { in: candidateUserIds }, isActive: true },
        select: {
          id: true,
          employeeCode: true,
          name: true,
          systemRole: true,
          designation: true,
          dailyCapacityHours: true,
          workingDays: true,
          primaryCentreId: true,
          primaryCentre: { select: { name: true } },
          managerId: true,
          manager: { select: { name: true } },
        },
      }),
      prisma.userSkill.findMany({
        where: { userId: { in: candidateUserIds } },
        include: { skill: { select: { name: true } } },
      }),
      prisma.holiday.findMany({
        where: { date: { gte: start, lte: end } },
        select: { date: true, orgUnitId: true },
      }),
      prisma.leave.findMany({
        where: {
          userId: { in: candidateUserIds },
          status: LeaveStatus.APPROVED,
          startDate: { lte: end },
          endDate: { gte: start },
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
          OR: [
            { assigneeId: { in: candidateUserIds } },
            { assignees: { some: { userId: { in: candidateUserIds } } } },
          ],
          status: { in: Array.from(ACTIVE_STATUSES) },
          approvalStatus: TaskApprovalStatus.APPROVED,
        },
        select: {
          assigneeId: true,
          assignees: { select: { userId: true } },
          estimatedHours: true,
          startDate: true,
          dueDate: true,
          status: true,
        },
      }),
      prisma.timesheet.findMany({
        where: {
          userId: { in: candidateUserIds },
          status: TimesheetStatus.APPROVED,
          workDate: { gte: start, lte: end },
        },
        select: {
          userId: true,
          workDate: true,
          hoursLogged: true,
          status: true,
        },
      }),
      prisma.skill.findMany({
        where: { id: { in: requiredSkills.map((s) => s.skillId) } },
        select: { id: true, name: true },
      }),
    ]);

  const skillNameMap = new Map(skillMeta.map((s) => [s.id, s.name]));
  const skillsByUser = new Map<
    string,
    Array<{ skillId: string; skillName: string; proficiency: number }>
  >();

  for (const us of userSkills) {
    const list = skillsByUser.get(us.userId) ?? [];
    list.push({
      skillId: us.skillId,
      skillName: us.skill.name,
      proficiency: us.proficiency,
    });
    skillsByUser.set(us.userId, list);
  }

  const candidateInputs: SmartAssignCandidateInput[] = users.map((u) => ({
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
      managerId: u.managerId ?? null,
      managerName: u.manager?.name ?? null,
      requiresManagerApproval: Boolean(approvalFlagMap.get(u.id)),
    },
    skills: skillsByUser.get(u.id) ?? [],
    holidays,
    leaves: leaves.filter((l) => l.userId === u.id),
    tasks: tasks
      .filter(
        (t) =>
          t.assigneeId === u.id ||
          t.assignees.some((a) => a.userId === u.id)
      )
      .map((t) => ({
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
    timesheets: timesheets.filter((ts) => ts.userId === u.id),
  }));

  return rankAssigneesForTask({
    candidates: candidateInputs,
    task: {
      estimatedHours,
      startDate: start,
      dueDate: end,
      requiredSkills: requiredSkills.map((rs) => ({
        ...rs,
        skillName: rs.skillName ?? skillNameMap.get(rs.skillId),
      })),
    },
  });
}
