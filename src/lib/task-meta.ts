import type {
  SystemRole,
  TaskApprovalStatus,
  TaskPriority,
  TaskType,
} from "@prisma/client";

export interface TaskTypeMeta {
  value: TaskType;
  label: string;
  badgeClass: string;
}

export const TASK_TYPE_OPTIONS: TaskTypeMeta[] = [
  {
    value: "TEACHING",
    label: "Teaching",
    badgeClass: "bg-teal-50 text-teal-800 border-teal-200",
  },
  {
    value: "QUESTION_PAPER",
    label: "Question Paper",
    badgeClass: "bg-sky-50 text-sky-800 border-sky-200",
  },
  {
    value: "INVIGILATION",
    label: "Invigilation",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
  {
    value: "TECH_RELATED",
    label: "Tech Related",
    badgeClass: "bg-cyan-50 text-cyan-800 border-cyan-200",
  },
  {
    value: "STUDENT_QUERY",
    label: "Student Query",
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
  {
    value: "OTHERS",
    label: "Others",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
  },
];

export const TASK_TYPE_META: Record<TaskType, TaskTypeMeta> = Object.fromEntries(
  TASK_TYPE_OPTIONS.map((opt) => [opt.value, opt])
) as Record<TaskType, TaskTypeMeta>;

export const TASK_APPROVAL_BADGE: Record<
  TaskApprovalStatus,
  { label: string; badgeClass: string }
> = {
  PENDING_APPROVAL: {
    label: "Pending Approval",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-300",
  },
  APPROVED: {
    label: "Approved",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  REJECTED: {
    label: "Rejected",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
  },
};

function toUtcMidnightMs(value: Date | string): number {
  if (value instanceof Date) {
    return Date.UTC(
      value.getUTCFullYear(),
      value.getUTCMonth(),
      value.getUTCDate()
    );
  }
  const iso = value.slice(0, 10);
  const parts = iso.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return NaN;
  }
  return Date.UTC(parts[0], parts[1] - 1, parts[2]);
}

/**
 * Returns true when an HOD or Director assigns a HIGH/CRITICAL task to a
 * report with turnaround <= 24 hours (dueDate - startDate <= 1d or dueDate - today <= 1d).
 */
export function isCritical24HourAssignment(params: {
  actorRole: SystemRole;
  priority: TaskPriority;
  startDate: Date | string;
  dueDate: Date | string;
  isSelfAssigned?: boolean;
  hasAssignees?: boolean;
  referenceDate?: Date;
}): boolean {
  if (params.actorRole !== "DIRECTOR" && params.actorRole !== "HOD") {
    return false;
  }
  if (!params.hasAssignees || params.isSelfAssigned) {
    return false;
  }
  if (params.priority !== "HIGH" && params.priority !== "CRITICAL") {
    return false;
  }

  const startMs = toUtcMidnightMs(params.startDate);
  const dueMs = toUtcMidnightMs(params.dueDate);
  if (!Number.isFinite(startMs) || !Number.isFinite(dueMs)) return false;

  const oneDayMs = 86_400_000;
  const spanMs = dueMs - startMs;
  if (spanMs >= 0 && spanMs <= oneDayMs) {
    return true;
  }

  const now = params.referenceDate ?? new Date();
  const todayMs = toUtcMidnightMs(now);
  return dueMs - todayMs <= oneDayMs;
}

/**
 * Resolves upward recipients for Level-2 escalations: actor's direct manager
 * (Director for HOD, Academic Head for Director) if present, otherwise all active Academic Heads.
 */
export function resolveUpwardEscalationRecipientIds(params: {
  actorUserId: string;
  actorManagerId: string | null;
  academicHeadUserIds: string[];
}): string[] {
  if (params.actorManagerId && params.actorManagerId !== params.actorUserId) {
    return [params.actorManagerId];
  }
  const heads = params.academicHeadUserIds.filter(
    (id) => id !== params.actorUserId
  );
  return Array.from(
    new Set(heads.length > 0 ? heads : params.academicHeadUserIds)
  );
}

export function formatLevel2EscalationMessage(params: {
  managerName: string;
  taskTitle: string;
  juniorNames: string[];
  justification: string;
}): string {
  const assigneeLabel =
    params.juniorNames.length > 0
      ? params.juniorNames.join(", ")
      : "team member";
  return `${params.managerName} assigned a critical 24-hour task '${params.taskTitle}' to ${assigneeLabel}. Reason: ${params.justification}`;
}
