import {
  LeaveStatus,
  OrgUnitType,
  SystemRole,
  TaskApprovalStatus,
  TaskPriority,
  TaskStatus,
  TaskType,
  TimesheetStatus,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getAccessibleOrgUnitIds, getAccessibleUserIds } from "@/lib/rbac";

export type UtilizationBand = "UNDER_UTILIZED" | "OPTIMAL" | "OVERLOADED";

export interface CapacityUserInput {
  id: string;
  employeeCode: string;
  name: string;
  role: SystemRole;
  designation: string | null;
  dailyCapacityHours: number;
  workingDays: number[];
  primaryCentreId: string | null;
  primaryCentreName: string | null;
  managerId?: string | null;
  managerName?: string | null;
}

export interface CapacityHolidayInput {
  date: Date;
  orgUnitId: string | null;
}

export interface CapacityLeaveInput {
  userId: string;
  startDate: Date;
  endDate: Date;
  hoursPerDay: number;
  status: LeaveStatus;
}

export interface CapacityTaskInput {
  assigneeId: string | null;
  assigneeIds?: string[];
  estimatedHours: number;
  startDate: Date;
  dueDate: Date;
  status: TaskStatus;
  approvalStatus?: TaskApprovalStatus;
}

export interface CapacityTimesheetInput {
  userId: string;
  workDate: Date;
  hoursLogged: number;
  status: TimesheetStatus;
}

export interface UserCapacityMetrics {
  userId: string;
  employeeCode: string;
  name: string;
  role: SystemRole;
  designation: string | null;
  primaryCentreId: string | null;
  primaryCentreName: string | null;
  managerId: string | null;
  managerName: string | null;
  dailyCapacityHours: number;
  workingDaysCount: number;
  standardHours: number;
  holidayHours: number;
  approvedLeaveHours: number;
  deductionHours: number;
  availableHours: number;
  plannedHours: number;
  actualHours: number;
  plannedUtilizationPct: number;
  actualUtilizationPct: number;
  band: UtilizationBand;
}

export interface OrgUnitCapacityMember extends UserCapacityMetrics {
  allocationPercent: number;
  weightedStandardHours: number;
  weightedDeductionHours: number;
  weightedHolidayHours: number;
  weightedLeaveHours: number;
  weightedAvailableHours: number;
  weightedPlannedHours: number;
  weightedActualHours: number;
}

export interface OrgUnitCapacityNode {
  id: string;
  code: string;
  name: string;
  type: OrgUnitType;
  description: string | null;
  parentId: string | null;
  leadId: string | null;
  leadName: string | null;
  headcount: number;
  standardHours: number;
  holidayHours: number;
  approvedLeaveHours: number;
  availableHours: number;
  plannedHours: number;
  actualHours: number;
  plannedUtilizationPct: number;
  actualUtilizationPct: number;
  band: UtilizationBand;
  children: OrgUnitCapacityNode[];
}

const ACTIVE_TASK_STATUSES = new Set<TaskStatus>([
  TaskStatus.TODO,
  TaskStatus.IN_PROGRESS,
  TaskStatus.IN_REVIEW,
  TaskStatus.BLOCKED,
]);

const TYPE_ORDER: Record<OrgUnitType, number> = {
  ORGANIZATION: 0,
  CENTRE: 1,
  VERTICAL: 2,
  DEPARTMENT: 2,
  SUB_VERTICAL: 3,
  TEAM: 3,
  SUB_TEAM: 4,
};

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function toUtcDate(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
}

export function formatIsoDate(date: Date): string {
  return toUtcDate(date).toISOString().slice(0, 10);
}

export function parseDateParam(value: string | null | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(y, m - 1, d));
  if (
    parsed.getUTCFullYear() !== y ||
    parsed.getUTCMonth() !== m - 1 ||
    parsed.getUTCDate() !== d
  ) {
    return null;
  }
  return parsed;
}

export function addUtcDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

export function getIsoWeekday(date: Date): number {
  const day = date.getUTCDay();
  return day === 0 ? 7 : day;
}

export function getDefaultWeekRange(referenceDate = new Date()): {
  startDate: Date;
  endDate: Date;
} {
  const localTodayUtc = new Date(
    Date.UTC(
      referenceDate.getFullYear(),
      referenceDate.getMonth(),
      referenceDate.getDate()
    )
  );
  const isoDay = getIsoWeekday(localTodayUtc); // 1=Mon .. 7=Sun
  const monday = addUtcDays(localTodayUtc, -(isoDay - 1));
  const friday = addUtcDays(monday, 4);
  return { startDate: monday, endDate: friday };
}

export function getUtilizationBand(plannedUtilizationPct: number): UtilizationBand {
  if (plannedUtilizationPct < 75) return "UNDER_UTILIZED";
  if (plannedUtilizationPct <= 95) return "OPTIMAL";
  return "OVERLOADED";
}

function enumerateDays(start: Date, end: Date): Date[] {
  const days: Date[] = [];
  let cursor = toUtcDate(start);
  const last = toUtcDate(end);
  while (cursor.getTime() <= last.getTime()) {
    days.push(cursor);
    cursor = addUtcDays(cursor, 1);
  }
  return days;
}

function countWorkingDaysInSpan(
  start: Date,
  end: Date,
  workingDaysSet: Set<number>
): number {
  let count = 0;
  for (const day of enumerateDays(start, end)) {
    if (workingDaysSet.has(getIsoWeekday(day))) {
      count++;
    }
  }
  return count;
}

export function computeTaskPeriodHours(params: {
  task: CapacityTaskInput;
  userId: string;
  rangeStart: Date;
  rangeEnd: Date;
  workingDaysSet: Set<number>;
}): number {
  const { task, userId, rangeStart, rangeEnd, workingDaysSet } = params;
  if (
    task.approvalStatus &&
    task.approvalStatus !== TaskApprovalStatus.APPROVED
  ) {
    return 0;
  }
  const assigneeList =
    task.assigneeIds && task.assigneeIds.length > 0
      ? task.assigneeIds
      : task.assigneeId
        ? [task.assigneeId]
        : [];
  if (!assigneeList.includes(userId)) return 0;
  if (!ACTIVE_TASK_STATUSES.has(task.status)) return 0;

  const start = toUtcDate(rangeStart);
  const end = toUtcDate(rangeEnd);
  const startMs = start.getTime();
  const endMs = end.getTime();

  const taskStart = toUtcDate(task.startDate);
  const taskEnd = toUtcDate(task.dueDate);
  if (taskEnd.getTime() < startMs || taskStart.getTime() > endMs) return 0;

  const allocatedEstimatedHours = task.estimatedHours / assigneeList.length;
  const overlapStart = taskStart.getTime() > startMs ? taskStart : start;
  const overlapEnd = taskEnd.getTime() < endMs ? taskEnd : end;

  const totalTaskWorkingDays = countWorkingDaysInSpan(
    taskStart,
    taskEnd,
    workingDaysSet
  );

  if (totalTaskWorkingDays > 0) {
    const overlapWorkingDays = countWorkingDaysInSpan(
      overlapStart,
      overlapEnd,
      workingDaysSet
    );
    return (
      allocatedEstimatedHours * (overlapWorkingDays / totalTaskWorkingDays)
    );
  }

  const totalCalendarDays =
    Math.floor((taskEnd.getTime() - taskStart.getTime()) / 86_400_000) + 1;
  const overlapCalendarDays =
    Math.floor(
      (overlapEnd.getTime() - overlapStart.getTime()) / 86_400_000
    ) + 1;
  if (totalCalendarDays > 0 && overlapCalendarDays > 0) {
    return allocatedEstimatedHours * (overlapCalendarDays / totalCalendarDays);
  }
  return 0;
}

/**
 * Pure calculation of individual workforce capacity, deductions, planned load,
 * actual logged hours, and utilization band over `[rangeStart, rangeEnd]`.
 */
export function calculateUserCapacity(params: {
  user: CapacityUserInput;
  rangeStart: Date;
  rangeEnd: Date;
  holidays: CapacityHolidayInput[];
  leaves: CapacityLeaveInput[];
  tasks: CapacityTaskInput[];
  timesheets: CapacityTimesheetInput[];
}): UserCapacityMetrics {
  const { user, rangeStart, rangeEnd, holidays, leaves, tasks, timesheets } =
    params;

  const start = toUtcDate(rangeStart);
  const end = toUtcDate(rangeEnd);
  const workingDaysSet = new Set(user.workingDays);

  // Applicable holiday date keys (YYYY-MM-DD) for this user's centre or org-wide
  const applicableHolidayKeys = new Set<string>();
  for (const h of holidays) {
    if (
      h.orgUnitId === null ||
      (user.primaryCentreId !== null && h.orgUnitId === user.primaryCentreId)
    ) {
      applicableHolidayKeys.add(formatIsoDate(h.date));
    }
  }

  // Only APPROVED leaves for this user
  const approvedLeaves = leaves.filter(
    (l) => l.userId === user.id && l.status === LeaveStatus.APPROVED
  );

  let workingDaysCount = 0;
  let holidayHours = 0;
  let approvedLeaveHours = 0;

  for (const day of enumerateDays(start, end)) {
    if (!workingDaysSet.has(getIsoWeekday(day))) {
      continue;
    }

    workingDaysCount++;
    const dayKey = formatIsoDate(day);

    if (applicableHolidayKeys.has(dayKey)) {
      holidayHours += user.dailyCapacityHours;
      continue;
    }

    const dayMs = day.getTime();
    let leaveHoursToday = 0;
    for (const leave of approvedLeaves) {
      const leaveStart = toUtcDate(leave.startDate).getTime();
      const leaveEnd = toUtcDate(leave.endDate).getTime();
      if (dayMs >= leaveStart && dayMs <= leaveEnd) {
        leaveHoursToday += leave.hoursPerDay;
      }
    }

    if (leaveHoursToday > 0) {
      approvedLeaveHours += Math.min(user.dailyCapacityHours, leaveHoursToday);
    }
  }

  const standardHours = workingDaysCount * user.dailyCapacityHours;
  const availableHours = Math.max(
    0,
    standardHours - holidayHours - approvedLeaveHours
  );

  // Planned hours: pro-rate active tasks overlapping [start, end]
  let plannedHours = 0;
  const startMs = start.getTime();
  const endMs = end.getTime();

  for (const task of tasks) {
    plannedHours += computeTaskPeriodHours({
      task,
      userId: user.id,
      rangeStart: start,
      rangeEnd: end,
      workingDaysSet,
    });
  }

  // Actual logged hours: APPROVED timesheets in [start, end]
  let actualHours = 0;
  for (const ts of timesheets) {
    if (ts.userId !== user.id) continue;
    if (ts.status !== TimesheetStatus.APPROVED) continue;
    const workMs = toUtcDate(ts.workDate).getTime();
    if (workMs >= startMs && workMs <= endMs) {
      actualHours += ts.hoursLogged;
    }
  }

  const rawPlannedUtil =
    availableHours > 0
      ? (plannedHours / availableHours) * 100
      : plannedHours > 0
        ? 100
        : 0;

  const rawActualUtil =
    availableHours > 0
      ? (actualHours / availableHours) * 100
      : actualHours > 0
        ? 100
        : 0;

  const band = getUtilizationBand(rawPlannedUtil);

  return {
    userId: user.id,
    employeeCode: user.employeeCode,
    name: user.name,
    role: user.role,
    designation: user.designation,
    primaryCentreId: user.primaryCentreId,
    primaryCentreName: user.primaryCentreName,
    managerId: user.managerId ?? null,
    managerName: user.managerName ?? null,
    dailyCapacityHours: user.dailyCapacityHours,
    workingDaysCount,
    standardHours: round2(standardHours),
    holidayHours: round2(holidayHours),
    approvedLeaveHours: round2(approvedLeaveHours),
    deductionHours: round2(holidayHours + approvedLeaveHours),
    availableHours: round2(availableHours),
    plannedHours: round2(plannedHours),
    actualHours: round2(actualHours),
    plannedUtilizationPct: round2(rawPlannedUtil),
    actualUtilizationPct: round2(rawActualUtil),
    band,
  };
}

export interface RawOrgUnitForRollup {
  id: string;
  code: string;
  name: string;
  type: OrgUnitType;
  description: string | null;
  parentId: string | null;
  leadId: string | null;
  leadName: string | null;
}

export interface RawMembershipForRollup {
  userId: string;
  orgUnitId: string;
  allocationPercent: number;
}

/**
 * Computes matrix-weighted OrgUnit capacity roll-ups across a tree without
 * double-counting employees who belong to multiple teams within the same parent subtree.
 */
export function buildOrgCapacityTree(params: {
  units: RawOrgUnitForRollup[];
  memberships: RawMembershipForRollup[];
  userCapacities: Map<string, UserCapacityMetrics>;
}): {
  roots: OrgUnitCapacityNode[];
  membersByUnitId: Map<string, OrgUnitCapacityMember[]>;
} {
  const { units, memberships, userCapacities } = params;
  const unitIds = new Set(units.map((u) => u.id));
  const childrenByParent = new Map<string | null, RawOrgUnitForRollup[]>();

  for (const unit of units) {
    const effectiveParent =
      unit.parentId && unitIds.has(unit.parentId) ? unit.parentId : null;
    const list = childrenByParent.get(effectiveParent) ?? [];
    list.push(unit);
    childrenByParent.set(effectiveParent, list);
  }

  const membershipsByUnit = new Map<string, RawMembershipForRollup[]>();
  for (const m of memberships) {
    if (!userCapacities.has(m.userId)) continue;
    const list = membershipsByUnit.get(m.orgUnitId) ?? [];
    list.push(m);
    membershipsByUnit.set(m.orgUnitId, list);
  }

  const membersByUnitId = new Map<string, OrgUnitCapacityMember[]>();

  function buildNode(unit: RawOrgUnitForRollup): {
    node: OrgUnitCapacityNode;
    allocByUser: Map<string, number>;
  } {
    const allocByUser = new Map<string, number>();

    for (const m of membershipsByUnit.get(unit.id) ?? []) {
      allocByUser.set(
        m.userId,
        (allocByUser.get(m.userId) ?? 0) + m.allocationPercent
      );
    }

    const rawChildren = (childrenByParent.get(unit.id) ?? [])
      .slice()
      .sort((a, b) => {
        const orderDiff = TYPE_ORDER[a.type] - TYPE_ORDER[b.type];
        return orderDiff !== 0 ? orderDiff : a.name.localeCompare(b.name);
      });

    const childNodes: OrgUnitCapacityNode[] = [];
    for (const child of rawChildren) {
      const built = buildNode(child);
      childNodes.push(built.node);
      for (const [uid, pct] of built.allocByUser.entries()) {
        allocByUser.set(uid, (allocByUser.get(uid) ?? 0) + pct);
      }
    }

    let standardHours = 0;
    let holidayHours = 0;
    let approvedLeaveHours = 0;
    let availableHours = 0;
    let plannedHours = 0;
    let actualHours = 0;
    const memberRows: OrgUnitCapacityMember[] = [];

    for (const [uid, rawAllocPct] of allocByUser.entries()) {
      const cap = userCapacities.get(uid);
      if (!cap) continue;

      const allocationPercent = Math.min(100, rawAllocPct);
      const weight = allocationPercent / 100;

      const wStandard = cap.standardHours * weight;
      const wHoliday = cap.holidayHours * weight;
      const wLeave = cap.approvedLeaveHours * weight;
      const wDeduction = cap.deductionHours * weight;
      const wAvailable = cap.availableHours * weight;
      const wPlanned = cap.plannedHours * weight;
      const wActual = cap.actualHours * weight;

      standardHours += wStandard;
      holidayHours += wHoliday;
      approvedLeaveHours += wLeave;
      availableHours += wAvailable;
      plannedHours += wPlanned;
      actualHours += wActual;

      memberRows.push({
        ...cap,
        allocationPercent: round2(allocationPercent),
        weightedStandardHours: round2(wStandard),
        weightedHolidayHours: round2(wHoliday),
        weightedLeaveHours: round2(wLeave),
        weightedDeductionHours: round2(wDeduction),
        weightedAvailableHours: round2(wAvailable),
        weightedPlannedHours: round2(wPlanned),
        weightedActualHours: round2(wActual),
      });
    }

    memberRows.sort((a, b) => a.employeeCode.localeCompare(b.employeeCode));
    membersByUnitId.set(unit.id, memberRows);

    const rawPlannedUtil =
      availableHours > 0
        ? (plannedHours / availableHours) * 100
        : plannedHours > 0
          ? 100
          : 0;
    const rawActualUtil =
      availableHours > 0
        ? (actualHours / availableHours) * 100
        : actualHours > 0
          ? 100
          : 0;

    return {
      node: {
        id: unit.id,
        code: unit.code,
        name: unit.name,
        type: unit.type,
        description: unit.description,
        parentId: unit.parentId,
        leadId: unit.leadId,
        leadName: unit.leadName,
        headcount: memberRows.length,
        standardHours: round2(standardHours),
        holidayHours: round2(holidayHours),
        approvedLeaveHours: round2(approvedLeaveHours),
        availableHours: round2(availableHours),
        plannedHours: round2(plannedHours),
        actualHours: round2(actualHours),
        plannedUtilizationPct: round2(rawPlannedUtil),
        actualUtilizationPct: round2(rawActualUtil),
        band: getUtilizationBand(rawPlannedUtil),
        children: childNodes,
      },
      allocByUser,
    };
  }

  const roots = (childrenByParent.get(null) ?? [])
    .slice()
    .sort((a, b) => {
      const orderDiff = TYPE_ORDER[a.type] - TYPE_ORDER[b.type];
      return orderDiff !== 0 ? orderDiff : a.name.localeCompare(b.name);
    })
    .map((root) => buildNode(root).node);

  return { roots, membersByUnitId };
}

/**
 * Prisma-backed helper that loads scoped users, holidays, leaves, tasks, and
 * timesheets for `[rangeStart, rangeEnd]` and computes capacity + org tree roll-ups.
 */
export async function getScopedCapacityOverview(params: {
  actorUserId: string;
  rangeStart: Date;
  rangeEnd: Date;
  filterOrgUnitId?: string;
}) {
  const { actorUserId, rangeStart, rangeEnd, filterOrgUnitId } = params;
  const start = toUtcDate(rangeStart);
  const end = toUtcDate(rangeEnd);

  const [accessibleOrgUnitIds, accessibleUserIds] = await Promise.all([
    getAccessibleOrgUnitIds(actorUserId),
    getAccessibleUserIds(actorUserId),
  ]);

  const [users, orgUnits, memberships, holidays, leaves, tasks, timesheets] =
    await Promise.all([
      prisma.user.findMany({
        where: { id: { in: accessibleUserIds }, isActive: true },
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
        orderBy: { employeeCode: "asc" },
      }),
      prisma.orgUnit.findMany({
        where: { id: { in: accessibleOrgUnitIds } },
        select: {
          id: true,
          code: true,
          name: true,
          type: true,
          description: true,
          parentId: true,
          leadId: true,
          lead: { select: { name: true } },
        },
        orderBy: [{ type: "asc" }, { name: "asc" }],
      }),
      prisma.teamMembership.findMany({
        where: {
          userId: { in: accessibleUserIds },
          orgUnitId: { in: accessibleOrgUnitIds },
        },
        select: {
          userId: true,
          orgUnitId: true,
          allocationPercent: true,
        },
      }),
      prisma.holiday.findMany({
        where: {
          date: { gte: start, lte: end },
        },
        select: { date: true, orgUnitId: true },
      }),
      prisma.leave.findMany({
        where: {
          userId: { in: accessibleUserIds },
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
            { assigneeId: { in: accessibleUserIds } },
            { assignees: { some: { userId: { in: accessibleUserIds } } } },
          ],
          status: { in: Array.from(ACTIVE_TASK_STATUSES) },
          approvalStatus: TaskApprovalStatus.APPROVED,
          startDate: { lte: end },
          dueDate: { gte: start },
        },
        select: {
          assigneeId: true,
          assignees: { select: { userId: true } },
          estimatedHours: true,
          startDate: true,
          dueDate: true,
          status: true,
          approvalStatus: true,
        },
      }),
      prisma.timesheet.findMany({
        where: {
          userId: { in: accessibleUserIds },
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
    ]);

  const userCapacityMap = new Map<string, UserCapacityMetrics>();
  for (const u of users) {
    const metrics = calculateUserCapacity({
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
        managerId: u.managerId,
        managerName: u.manager?.name ?? null,
      },
      rangeStart: start,
      rangeEnd: end,
      holidays,
      leaves,
      tasks: tasks.map((t) => ({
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
      timesheets,
    });
    userCapacityMap.set(u.id, metrics);
  }

  const { roots, membersByUnitId } = buildOrgCapacityTree({
    units: orgUnits.map((u) => ({
      id: u.id,
      code: u.code,
      name: u.name,
      type: u.type,
      description: u.description,
      parentId: u.parentId,
      leadId: u.leadId,
      leadName: u.lead?.name ?? null,
    })),
    memberships,
    userCapacities: userCapacityMap,
  });

  // If filterOrgUnitId is specified and accessible, return that unit's members; otherwise all scoped users
  let people: UserCapacityMetrics[] = Array.from(userCapacityMap.values());
  let weightedMembers: OrgUnitCapacityMember[] | null = null;

  if (filterOrgUnitId) {
    if (!accessibleOrgUnitIds.includes(filterOrgUnitId)) {
      return null;
    }
    const unitMembers = membersByUnitId.get(filterOrgUnitId) ?? [];
    weightedMembers = unitMembers;
    const memberIds = new Set(unitMembers.map((m) => m.userId));
    people = people.filter((p) => memberIds.has(p.userId));
  }

  const normalizedRows = weightedMembers
    ? weightedMembers.map((m) => ({
        standardHours: m.weightedStandardHours,
        holidayHours: m.weightedHolidayHours,
        approvedLeaveHours: m.weightedLeaveHours,
        availableHours: m.weightedAvailableHours,
        plannedHours: m.weightedPlannedHours,
        actualHours: m.weightedActualHours,
      }))
    : people.map((p) => ({
        standardHours: p.standardHours,
        holidayHours: p.holidayHours,
        approvedLeaveHours: p.approvedLeaveHours,
        availableHours: p.availableHours,
        plannedHours: p.plannedHours,
        actualHours: p.actualHours,
      }));

  const totals = normalizedRows.reduce(
    (acc, row) => ({
      standardHours: acc.standardHours + row.standardHours,
      holidayHours: acc.holidayHours + row.holidayHours,
      approvedLeaveHours: acc.approvedLeaveHours + row.approvedLeaveHours,
      availableHours: acc.availableHours + row.availableHours,
      plannedHours: acc.plannedHours + row.plannedHours,
      actualHours: acc.actualHours + row.actualHours,
    }),
    {
      standardHours: 0,
      holidayHours: 0,
      approvedLeaveHours: 0,
      availableHours: 0,
      plannedHours: 0,
      actualHours: 0,
    }
  );

  const totalStandardHours = round2(totals.standardHours);
  const totalHolidayHours = round2(totals.holidayHours);
  const totalApprovedLeaveHours = round2(totals.approvedLeaveHours);
  const totalAvailableHours = round2(totals.availableHours);
  const totalPlannedHours = round2(totals.plannedHours);
  const totalActualHours = round2(totals.actualHours);
  const avgUtilizationPct = round2(
    totalAvailableHours > 0
      ? (totalPlannedHours / totalAvailableHours) * 100
      : totalPlannedHours > 0
        ? 100
        : 0
  );

  return {
    range: {
      startDate: formatIsoDate(start),
      endDate: formatIsoDate(end),
    },
    summary: {
      headcount: normalizedRows.length,
      standardHours: totalStandardHours,
      holidayHours: totalHolidayHours,
      approvedLeaveHours: totalApprovedLeaveHours,
      availableHours: totalAvailableHours,
      plannedHours: totalPlannedHours,
      actualHours: totalActualHours,
      avgUtilizationPct,
      band: getUtilizationBand(avgUtilizationPct),
    },
    people,
    weightedMembers,
    roots,
    membersByUnitId,
  };
}

export interface UtilizationDrilldownTaskRow {
  id: string;
  code: string;
  title: string;
  taskType: TaskType;
  priority: TaskPriority;
  status: TaskStatus;
  approvalStatus: TaskApprovalStatus;
  dueDate: string;
  startDate: string;
  totalEstimatedHours: number;
  assigneeCount: number;
  periodAllocatedHours: number;
  utilizationContributionPct: number;
  orgUnitName: string;
}

export interface UserUtilizationDrilldownResult {
  range: { startDate: string; endDate: string };
  user: {
    id: string;
    employeeCode: string;
    name: string;
    role: SystemRole;
    designation: string | null;
    primaryCentreName: string | null;
    managerName: string | null;
    teams: Array<{
      orgUnitId: string;
      orgUnitName: string;
      orgUnitType: OrgUnitType;
      allocationPercent: number;
    }>;
  };
  capacity: UserCapacityMetrics;
  contributingTasks: UtilizationDrilldownTaskRow[];
  pendingTasks: Array<{
    id: string;
    code: string;
    title: string;
    taskType: TaskType;
    priority: TaskPriority;
    status: TaskStatus;
    dueDate: string;
    estimatedHours: number;
  }>;
}

/**
 * Computes a user's exact capacity breakdown and all active APPROVED tasks
 * driving their utilization % over [rangeStart, rangeEnd].
 */
export async function getUserUtilizationDrilldown(params: {
  targetUserId: string;
  rangeStart?: Date;
  rangeEnd?: Date;
}): Promise<UserUtilizationDrilldownResult | null> {
  const defaults = getDefaultWeekRange();
  const start = toUtcDate(params.rangeStart ?? defaults.startDate);
  const end = toUtcDate(params.rangeEnd ?? defaults.endDate);

  const user = await prisma.user.findUnique({
    where: { id: params.targetUserId },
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
      memberships: {
        select: {
          orgUnitId: true,
          allocationPercent: true,
          orgUnit: { select: { name: true, type: true } },
        },
        orderBy: [{ isPrimary: "desc" }, { allocationPercent: "desc" }],
      },
    },
  });

  if (!user) return null;

  const [holidays, leaves, rawTasks, timesheets] = await Promise.all([
    prisma.holiday.findMany({
      where: { date: { gte: start, lte: end } },
      select: { date: true, orgUnitId: true },
    }),
    prisma.leave.findMany({
      where: {
        userId: user.id,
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
          { assigneeId: user.id },
          { assignees: { some: { userId: user.id } } },
        ],
        status: { in: Array.from(ACTIVE_TASK_STATUSES) },
        approvalStatus: {
          in: [TaskApprovalStatus.APPROVED, TaskApprovalStatus.PENDING_APPROVAL],
        },
      },
      include: {
        orgUnit: { select: { name: true } },
        assignees: { select: { userId: true } },
      },
      orderBy: [{ dueDate: "asc" }, { priority: "desc" }],
    }),
    prisma.timesheet.findMany({
      where: {
        userId: user.id,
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
  ]);

  const approvedTasks = rawTasks.filter(
    (t) => t.approvalStatus === TaskApprovalStatus.APPROVED
  );
  const pendingTasks = rawTasks.filter(
    (t) => t.approvalStatus === TaskApprovalStatus.PENDING_APPROVAL
  );

  const normalizedTasks = approvedTasks.map((t) => ({
    raw: t,
    input: {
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
      approvalStatus: t.approvalStatus,
    } satisfies CapacityTaskInput,
  }));

  const capacity = calculateUserCapacity({
    user: {
      id: user.id,
      employeeCode: user.employeeCode,
      name: user.name,
      role: user.systemRole,
      designation: user.designation,
      dailyCapacityHours: user.dailyCapacityHours,
      workingDays: user.workingDays,
      primaryCentreId: user.primaryCentreId,
      primaryCentreName: user.primaryCentre?.name ?? null,
      managerId: user.managerId,
      managerName: user.manager?.name ?? null,
    },
    rangeStart: start,
    rangeEnd: end,
    holidays,
    leaves,
    tasks: normalizedTasks.map((x) => x.input),
    timesheets,
  });

  const workingDaysSet = new Set(
    user.workingDays.length > 0 ? user.workingDays : [1, 2, 3, 4, 5]
  );

  const contributingTasks: UtilizationDrilldownTaskRow[] = normalizedTasks
    .map(({ raw, input }) => {
      const periodAllocatedHours = round2(
        computeTaskPeriodHours({
          task: input,
          userId: user.id,
          rangeStart: start,
          rangeEnd: end,
          workingDaysSet,
        })
      );
      if (periodAllocatedHours <= 0) return null;
      const utilizationContributionPct = round2(
        capacity.availableHours > 0
          ? (periodAllocatedHours / capacity.availableHours) * 100
          : 100
      );
      const assigneeCount = Math.max(1, input.assigneeIds?.length ?? 1);
      return {
        id: raw.id,
        code: raw.code,
        title: raw.title,
        taskType: raw.taskType,
        priority: raw.priority,
        status: raw.status,
        approvalStatus: raw.approvalStatus,
        startDate: formatIsoDate(raw.startDate),
        dueDate: formatIsoDate(raw.dueDate),
        totalEstimatedHours: raw.estimatedHours,
        assigneeCount,
        periodAllocatedHours,
        utilizationContributionPct,
        orgUnitName: raw.orgUnit.name,
      };
    })
    .filter((row): row is UtilizationDrilldownTaskRow => row !== null)
    .sort((a, b) => b.periodAllocatedHours - a.periodAllocatedHours);

  return {
    range: {
      startDate: formatIsoDate(start),
      endDate: formatIsoDate(end),
    },
    user: {
      id: user.id,
      employeeCode: user.employeeCode,
      name: user.name,
      role: user.systemRole,
      designation: user.designation,
      primaryCentreName: user.primaryCentre?.name ?? null,
      managerName: user.manager?.name ?? null,
      teams: user.memberships.map((m) => ({
        orgUnitId: m.orgUnitId,
        orgUnitName: m.orgUnit.name,
        orgUnitType: m.orgUnit.type,
        allocationPercent: m.allocationPercent,
      })),
    },
    capacity,
    contributingTasks,
    pendingTasks: pendingTasks.map((t) => ({
      id: t.id,
      code: t.code,
      title: t.title,
      taskType: t.taskType,
      priority: t.priority,
      status: t.status,
      dueDate: formatIsoDate(t.dueDate),
      estimatedHours: t.estimatedHours,
    })),
  };
}
