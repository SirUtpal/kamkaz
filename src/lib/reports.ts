import {
  SystemRole,
  TaskApprovalStatus,
  TaskStatus,
  TimesheetStatus,
} from "@prisma/client";
import * as XLSX from "xlsx";
import {
  formatIsoDate,
  getDefaultWeekRange,
  getScopedCapacityOverview,
  round2,
  type OrgUnitCapacityNode,
} from "@/lib/capacity";
import { prisma } from "@/lib/prisma";
import { getAccessibleOrgUnitIds, getAccessibleUserIds } from "@/lib/rbac";
import { TASK_TYPE_META } from "@/lib/task-meta";
import { getTaskVisibilityWhereForUser } from "@/lib/task-visibility";

export type ReportDataset =
  | "utilization"
  | "workload"
  | "timesheets"
  | "at-risk";

export interface UtilizationReportRow {
  employeeCode: string;
  name: string;
  role: string;
  centre: string;
  dailyCapacityHours: number;
  standardHours: number;
  holidayHours: number;
  approvedLeaveHours: number;
  availableHours: number;
  plannedHours: number;
  actualHours: number;
  plannedUtilizationPct: number;
  actualUtilizationPct: number;
  band: string;
}

export interface WorkloadReportRow {
  code: string;
  name: string;
  type: string;
  lead: string;
  headcount: number;
  standardHours: number;
  availableHours: number;
  plannedHours: number;
  actualHours: number;
  plannedUtilizationPct: number;
  actualUtilizationPct: number;
  band: string;
}

export interface TimesheetReportRow {
  employeeCode: string;
  name: string;
  centre: string;
  draftHours: number;
  submittedHours: number;
  approvedHours: number;
  rejectedHours: number;
  totalLoggedHours: number;
  entryCount: number;
}

export interface AtRiskReportRow {
  category: "OVERDUE_TASK" | "DEADLINE_RISK" | "OVERLOADED_EMPLOYEE";
  reference: string;
  titleOrName: string;
  taskType: string;
  approvalStatus: string;
  teamOrCentre: string;
  severity: "CRITICAL" | "WARNING";
  metric: string;
  details: string;
}

function flattenOrgCapacityNodes(
  nodes: OrgUnitCapacityNode[]
): OrgUnitCapacityNode[] {
  const result: OrgUnitCapacityNode[] = [];
  for (const n of nodes) {
    result.push(n);
    result.push(...flattenOrgCapacityNodes(n.children));
  }
  return result;
}

export async function generateScopedReportDatasets(params: {
  actorUserId: string;
  actorRole: SystemRole;
  rangeStart?: Date;
  rangeEnd?: Date;
  orgUnitId?: string;
}) {
  const defaults = getDefaultWeekRange();
  const start = params.rangeStart ?? defaults.startDate;
  const end = params.rangeEnd ?? defaults.endDate;

  const overview = await getScopedCapacityOverview({
    actorUserId: params.actorUserId,
    rangeStart: start,
    rangeEnd: end,
    filterOrgUnitId: params.orgUnitId,
  });

  if (!overview) {
    return null;
  }

  const scopedUserIds = overview.people.map((p) => p.userId);
  const [accessibleOrgIds, allAccessibleUsers, taskVisibilityWhere] =
    await Promise.all([
      getAccessibleOrgUnitIds(params.actorUserId),
      getAccessibleUserIds(params.actorUserId),
      getTaskVisibilityWhereForUser(params.actorUserId, params.actorRole),
    ]);

  const targetUserIds =
    scopedUserIds.length > 0 ? scopedUserIds : allAccessibleUsers;

  const now = new Date();
  const todayUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );

  const [timesheetEntries, activeTasks, orgUnitsMeta] = await Promise.all([
    prisma.timesheet.findMany({
      where: {
        userId: { in: targetUserIds },
        workDate: { gte: start, lte: end },
      },
      select: {
        userId: true,
        hoursLogged: true,
        status: true,
      },
    }),
    prisma.task.findMany({
      where: {
        AND: [
          taskVisibilityWhere,
          {
            status: {
              in: [
                TaskStatus.TODO,
                TaskStatus.IN_PROGRESS,
                TaskStatus.IN_REVIEW,
                TaskStatus.BLOCKED,
              ],
            },
            approvalStatus: TaskApprovalStatus.APPROVED,
            ...(params.orgUnitId ? { orgUnitId: params.orgUnitId } : {}),
          },
        ],
      },
      include: {
        orgUnit: { select: { name: true } },
        assignee: { select: { name: true, employeeCode: true } },
        assignees: {
          include: { user: { select: { name: true, employeeCode: true } } },
        },
      },
      orderBy: { dueDate: "asc" },
    }),
    prisma.orgUnit.findMany({
      where: { id: { in: accessibleOrgIds } },
      select: { id: true, code: true, name: true, type: true },
      orderBy: [{ type: "asc" }, { name: "asc" }],
    }),
  ]);

  // 1. Utilization Dataset
  const utilization: UtilizationReportRow[] = overview.people.map((p) => ({
    employeeCode: p.employeeCode,
    name: p.name,
    role: p.role,
    centre: p.primaryCentreName ?? "PW-IOI",
    dailyCapacityHours: p.dailyCapacityHours,
    standardHours: p.standardHours,
    holidayHours: p.holidayHours,
    approvedLeaveHours: p.approvedLeaveHours,
    availableHours: p.availableHours,
    plannedHours: p.plannedHours,
    actualHours: p.actualHours,
    plannedUtilizationPct: p.plannedUtilizationPct,
    actualUtilizationPct: p.actualUtilizationPct,
    band: p.band,
  }));

  // 2. Workload Distribution Dataset (by OrgUnit)
  const flatNodes = flattenOrgCapacityNodes(overview.roots);
  const filteredNodes = params.orgUnitId
    ? flatNodes.filter((n) => n.id === params.orgUnitId)
    : flatNodes;

  const workload: WorkloadReportRow[] = filteredNodes.map((n) => ({
    code: n.code,
    name: n.name,
    type: n.type,
    lead: n.leadName ?? "—",
    headcount: n.headcount,
    standardHours: n.standardHours,
    availableHours: n.availableHours,
    plannedHours: n.plannedHours,
    actualHours: n.actualHours,
    plannedUtilizationPct: n.plannedUtilizationPct,
    actualUtilizationPct: n.actualUtilizationPct,
    band: n.band,
  }));

  // 3. Timesheet Summary Dataset
  const tsMap = new Map<
    string,
    {
      draft: number;
      submitted: number;
      approved: number;
      rejected: number;
      count: number;
    }
  >();
  for (const e of timesheetEntries) {
    const cur = tsMap.get(e.userId) ?? {
      draft: 0,
      submitted: 0,
      approved: 0,
      rejected: 0,
      count: 0,
    };
    cur.count += 1;
    if (e.status === TimesheetStatus.DRAFT) cur.draft += e.hoursLogged;
    if (e.status === TimesheetStatus.SUBMITTED) cur.submitted += e.hoursLogged;
    if (e.status === TimesheetStatus.APPROVED) cur.approved += e.hoursLogged;
    if (e.status === TimesheetStatus.REJECTED) cur.rejected += e.hoursLogged;
    tsMap.set(e.userId, cur);
  }

  const timesheets: TimesheetReportRow[] = overview.people.map((p) => {
    const agg = tsMap.get(p.userId) ?? {
      draft: 0,
      submitted: 0,
      approved: 0,
      rejected: 0,
      count: 0,
    };
    return {
      employeeCode: p.employeeCode,
      name: p.name,
      centre: p.primaryCentreName ?? "PW-IOI",
      draftHours: round2(agg.draft),
      submittedHours: round2(agg.submitted),
      approvedHours: round2(agg.approved),
      rejectedHours: round2(agg.rejected),
      totalLoggedHours: round2(
        agg.draft + agg.submitted + agg.approved + agg.rejected
      ),
      entryCount: agg.count,
    };
  });

  // 4. At-Risk Work Dataset
  const atRisk: AtRiskReportRow[] = [];
  for (const p of overview.people) {
    if (p.plannedUtilizationPct > 95) {
      atRisk.push({
        category: "OVERLOADED_EMPLOYEE",
        reference: p.employeeCode,
        titleOrName: p.name,
        taskType: "—",
        approvalStatus: "—",
        teamOrCentre: p.primaryCentreName ?? "PW-IOI",
        severity: p.plannedUtilizationPct > 110 ? "CRITICAL" : "WARNING",
        metric: `${p.plannedUtilizationPct.toFixed(0)}% planned`,
        details: `${p.plannedHours.toFixed(1)}h planned vs ${p.availableHours.toFixed(1)}h available`,
      });
    }
  }

  for (const t of activeTasks) {
    const assigneeLabel =
      t.assignees.length > 0
        ? t.assignees.map((a) => a.user.name).join(", ")
        : t.assignee?.name ?? "Unassigned";
    const taskTypeLabel = TASK_TYPE_META[t.taskType]?.label ?? t.taskType;
    const hoursUntilDue =
      (t.dueDate.getTime() - todayUtc.getTime()) / 3_600_000;
    if (hoursUntilDue < 0) {
      atRisk.push({
        category: "OVERDUE_TASK",
        reference: t.code,
        titleOrName: t.title,
        taskType: taskTypeLabel,
        approvalStatus: t.approvalStatus,
        teamOrCentre: t.orgUnit.name,
        severity: "CRITICAL",
        metric: `Due ${formatIsoDate(t.dueDate)}`,
        details: `${t.status} · Assignees: ${assigneeLabel} (${t.estimatedHours}h total)`,
      });
    } else if (
      hoursUntilDue <= 48 &&
      (t.status === TaskStatus.TODO || t.status === TaskStatus.BLOCKED)
    ) {
      atRisk.push({
        category: "DEADLINE_RISK",
        reference: t.code,
        titleOrName: t.title,
        taskType: taskTypeLabel,
        approvalStatus: t.approvalStatus,
        teamOrCentre: t.orgUnit.name,
        severity: "WARNING",
        metric: `Due ${formatIsoDate(t.dueDate)}`,
        details: `${t.status} within 48h · Assignees: ${assigneeLabel}`,
      });
    }
  }

  return {
    range: overview.range,
    orgUnits: orgUnitsMeta,
    datasets: {
      utilization,
      workload,
      timesheets,
      "at-risk": atRisk,
    },
  };
}

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function serializeDatasetToCsv(
  rows: Array<Record<string, unknown>>
): Buffer {
  if (rows.length === 0) {
    return Buffer.from("message\r\nNo records in scope\r\n", "utf-8");
  }
  const headers = Object.keys(rows[0]);
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((row) =>
      headers.map((header) => escapeCsvCell(row[header])).join(",")
    ),
  ];
  return Buffer.from(lines.join("\r\n") + "\r\n", "utf-8");
}

export function serializeDatasetToXlsx(
  sheetName: string,
  rows: Array<Record<string, unknown>>
): Buffer {
  const safeRows =
    rows.length > 0 ? rows : [{ message: "No records in scope" }];
  const worksheet = XLSX.utils.json_to_sheet(safeRows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
