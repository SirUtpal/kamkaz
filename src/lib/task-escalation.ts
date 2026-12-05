import type { SystemRole, TaskType } from "@prisma/client";
import { TASK_TYPE_META } from "@/lib/task-meta";

export interface EscalationUserNode {
  id: string;
  employeeCode: string;
  name: string;
  systemRole: SystemRole;
  designation: string | null;
  managerId: string | null;
  primaryCentreId: string | null;
}

export interface NotifiedEscalationUser {
  id: string;
  employeeCode: string;
  name: string;
  systemRole: SystemRole;
  designation: string | null;
}

export interface AcademicCoordinatorClassApprovalResult {
  requiresHodApproval: boolean;
  hodApprover: EscalationUserNode | null;
}

/**
 * Normalizes a Date or date string to a canonical `YYYY-MM-DD` UTC calendar string.
 */
export function toCalendarIsoDate(value: Date | string): string | null {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const year = value.getUTCFullYear();
    const month = String(value.getUTCMonth() + 1).padStart(2, "0");
    const day = String(value.getUTCDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
  const trimmed = value.trim().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return toCalendarIsoDate(parsed);
}

/**
 * Returns true when `dueDate` falls on the exact same calendar day as `startDate`
 * or `referenceDate` (defaults to today's UTC calendar date).
 */
export function isSameDayDeadline(params: {
  startDate?: Date | string | null;
  dueDate: Date | string;
  referenceDate?: Date | string;
}): boolean {
  const dueIso = toCalendarIsoDate(params.dueDate);
  if (!dueIso) return false;

  const startIso = params.startDate
    ? toCalendarIsoDate(params.startDate)
    : null;
  if (startIso && dueIso === startIso) {
    return true;
  }

  const refIso = toCalendarIsoDate(params.referenceDate ?? new Date());
  return Boolean(refIso && dueIso === refIso);
}

/**
 * Enforces the PW-IOI Academic Coordinator Same-Day Class Rule:
 * When an ACADEMIC_COORDINATOR assigns a TEACHING (class) task due on the same
 * calendar day, HOD approval is required before activation, with the centre HOD
 * set as the designated pending approver.
 */
export function evaluateAcademicCoordinatorSameDayClass(params: {
  creator: EscalationUserNode;
  taskType: TaskType;
  isSameDay: boolean;
  assignees: EscalationUserNode[];
  activeUsers: EscalationUserNode[];
}): AcademicCoordinatorClassApprovalResult {
  const { creator, taskType, isSameDay, assignees, activeUsers } = params;

  if (
    !isSameDay ||
    creator.systemRole !== "ACADEMIC_COORDINATOR" ||
    taskType !== "TEACHING"
  ) {
    return { requiresHodApproval: false, hodApprover: null };
  }

  const userById = new Map(activeUsers.map((u) => [u.id, u]));

  // 1. Prefer a direct reporting manager of any assignee who holds the HOD role
  for (const assignee of assignees) {
    if (!assignee.managerId) continue;
    const mgr = userById.get(assignee.managerId);
    if (mgr && mgr.systemRole === "HOD" && mgr.id !== creator.id) {
      return { requiresHodApproval: true, hodApprover: mgr };
    }
  }

  // 2. Otherwise match the active HOD for the creator's or assignee's centre
  const targetCentreId =
    creator.primaryCentreId ??
    assignees.find((a) => a.primaryCentreId)?.primaryCentreId ??
    null;

  const centreHod =
    activeUsers.find(
      (u) =>
        u.systemRole === "HOD" &&
        u.id !== creator.id &&
        targetCentreId !== null &&
        u.primaryCentreId === targetCentreId
    ) ??
    activeUsers.find((u) => u.systemRole === "HOD" && u.id !== creator.id) ??
    null;

  if (centreHod) {
    return { requiresHodApproval: true, hodApprover: centreHod };
  }

  // 3. Fallback to direct manager or Academic Head if no HOD node exists
  const fallback =
    (creator.managerId ? userById.get(creator.managerId) : null) ??
    activeUsers.find(
      (u) => u.systemRole === "ACADEMIC_HEAD" && u.id !== creator.id
    ) ??
    null;

  return { requiresHodApproval: Boolean(fallback), hodApprover: fallback };
}

/**
 * Resolves leadership recipients **one level higher** in the reporting chain
 * when a same-day critical task is assigned:
 * - Academic Coordinator same-day class -> Centre Director (one level above HOD)
 * - HOD same-day task (e.g., to Faculty) -> Centre Director (one level above HOD)
 * - Director same-day task -> Academic Head
 * - Faculty / Contributor / other roles -> direct manager (or Academic Head fallback)
 * - Academic Head (global root) -> other active Academic Heads if any, else empty
 */
export function resolveSameDayEscalationTargets(params: {
  creator: EscalationUserNode;
  taskType: TaskType;
  assignees: EscalationUserNode[];
  activeUsers: EscalationUserNode[];
  hodApprover?: EscalationUserNode | null;
}): EscalationUserNode[] {
  const { creator, taskType, assignees, activeUsers, hodApprover } = params;
  const userById = new Map(activeUsers.map((u) => [u.id, u]));

  const pickDirectorForCentre = (
    centreId: string | null
  ): EscalationUserNode | null =>
    activeUsers.find(
      (u) =>
        u.systemRole === "DIRECTOR" &&
        u.id !== creator.id &&
        centreId !== null &&
        u.primaryCentreId === centreId
    ) ?? null;

  const pickAcademicHeads = (): EscalationUserNode[] =>
    activeUsers.filter(
      (u) => u.systemRole === "ACADEMIC_HEAD" && u.id !== creator.id
    );

  const recipients: EscalationUserNode[] = [];
  const addUnique = (node: EscalationUserNode | null | undefined) => {
    if (!node || node.id === creator.id) return;
    if (!recipients.some((r) => r.id === node.id)) {
      recipients.push(node);
    }
  };

  if (
    creator.systemRole === "ACADEMIC_COORDINATOR" &&
    taskType === "TEACHING"
  ) {
    // Notify one level above HOD -> Centre Director
    const hodMgr = hodApprover?.managerId
      ? userById.get(hodApprover.managerId)
      : null;
    const creatorMgr = creator.managerId
      ? userById.get(creator.managerId)
      : null;
    const centreDir = pickDirectorForCentre(
      hodApprover?.primaryCentreId ?? creator.primaryCentreId
    );
    addUnique(hodMgr ?? creatorMgr ?? centreDir);
    if (recipients.length === 0) {
      pickAcademicHeads().forEach(addUnique);
    }
    return recipients;
  }

  if (creator.systemRole === "HOD") {
    const directMgr = creator.managerId ? userById.get(creator.managerId) : null;
    const centreDir = pickDirectorForCentre(creator.primaryCentreId);
    addUnique(directMgr ?? centreDir);
    if (recipients.length === 0) {
      pickAcademicHeads().forEach(addUnique);
    }
    return recipients;
  }

  if (creator.systemRole === "DIRECTOR") {
    const directMgr = creator.managerId ? userById.get(creator.managerId) : null;
    addUnique(directMgr);
    if (recipients.length === 0) {
      pickAcademicHeads().forEach(addUnique);
    }
    return recipients;
  }

  if (creator.systemRole === "ACADEMIC_HEAD") {
    // Global root: notify other Academic Heads only if present
    pickAcademicHeads().forEach(addUnique);
    return recipients;
  }

  // Academic Coordinator (non-class), Faculty, Facility Manager, SST Member -> direct manager one level up
  const directMgr = creator.managerId ? userById.get(creator.managerId) : null;
  addUnique(directMgr);
  if (recipients.length === 0) {
    for (const a of assignees) {
      if (a.managerId) addUnique(userById.get(a.managerId));
    }
  }
  if (recipients.length === 0) {
    pickAcademicHeads().forEach(addUnique);
  }
  return recipients;
}

export function toNotifiedUserSummary(
  node: EscalationUserNode
): NotifiedEscalationUser {
  return {
    id: node.id,
    employeeCode: node.employeeCode,
    name: node.name,
    systemRole: node.systemRole,
    designation: node.designation,
  };
}

export function formatSameDayCriticalMessage(params: {
  creatorName: string;
  taskTitle: string;
  taskType: TaskType;
  assigneeNames: string[];
  dueIso: string;
  requiresHodApproval?: boolean;
  hodName?: string | null;
}): string {
  const assigneeLabel =
    params.assigneeNames.length > 0
      ? params.assigneeNames.join(", ")
      : "assigned staff";
  const typeLabel = TASK_TYPE_META[params.taskType]?.label ?? params.taskType;

  if (params.requiresHodApproval) {
    const hodClause = params.hodName ? ` (${params.hodName})` : "";
    return `Same-day critical class '${params.taskTitle}' (${typeLabel}) was assigned by ${params.creatorName} to ${assigneeLabel} with deadline today (${params.dueIso}). Priority was auto-flagged as CRITICAL and requires HOD approval${hodClause} before activation.`;
  }

  return `${params.creatorName} assigned a same-day CRITICAL ${typeLabel} task '${params.taskTitle}' to ${assigneeLabel} (due ${params.dueIso}).`;
}
