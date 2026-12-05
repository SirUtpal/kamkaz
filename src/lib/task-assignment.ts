import type { SystemRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getAccessibleUserIds } from "@/lib/rbac";

export const SYSTEM_ROLE_RANK: Record<SystemRole, number> = {
  ACADEMIC_HEAD: 1,
  DIRECTOR: 2,
  HOD: 3,
  ACADEMIC_COORDINATOR: 3,
  FACULTY: 4,
  FACILITY_MANAGER: 4,
  SST_MEMBER: 4,
};

export interface AssignmentHierarchyNode {
  id: string;
  name: string;
  employeeCode: string;
  systemRole: SystemRole;
  managerId: string | null;
  primaryCentreId: string | null;
  designation?: string | null;
  primaryCentreName?: string | null;
  managerName?: string | null;
}

export type AssignmentRelationship =
  | "SELF"
  | "DIRECT_REPORT"
  | "SUBTREE"
  | "LOWER_TIER"
  | "PEER"
  | "UPWARD_OR_OUTSIDE";

export interface TargetEligibilityResult {
  allowed: boolean;
  relationship: AssignmentRelationship;
  reason?: string;
}

/**
 * Returns true if `candidateAncestorId` sits directly or indirectly above
 * `userId` in the reporting chain.
 */
export function isManagerAncestor(
  candidateAncestorId: string,
  userId: string,
  managerByUserId: Map<string, string | null>
): boolean {
  const visited = new Set<string>();
  let cursor = managerByUserId.get(userId) ?? null;
  while (cursor) {
    if (cursor === candidateAncestorId) return true;
    if (visited.has(cursor)) break;
    visited.add(cursor);
    cursor = managerByUserId.get(cursor) ?? null;
  }
  return false;
}

/**
 * Evaluates whether `actor` may assign a task to `target`:
 * - Permitted: self, direct/indirect reports in subtree, lower role tiers in
 *   the actor's centre/scope, or same-hierarchy-level peers.
 * - Forbidden: upward assignments (higher SystemRole rank or reporting manager ancestors).
 */
export function canAssignTarget(params: {
  actor: AssignmentHierarchyNode;
  target: AssignmentHierarchyNode;
  managerByUserId: Map<string, string | null>;
  accessibleUserIds?: Set<string>;
}): TargetEligibilityResult {
  const { actor, target, managerByUserId, accessibleUserIds } = params;

  if (target.id === actor.id) {
    return { allowed: true, relationship: "SELF" };
  }

  if (actor.systemRole === "ACADEMIC_HEAD") {
    return {
      allowed: true,
      relationship:
        target.managerId === actor.id ? "DIRECT_REPORT" : "LOWER_TIER",
    };
  }

  if (isManagerAncestor(target.id, actor.id, managerByUserId)) {
    return {
      allowed: false,
      relationship: "UPWARD_OR_OUTSIDE",
      reason: "Cannot assign tasks upward to your reporting manager",
    };
  }

  const actorRank = SYSTEM_ROLE_RANK[actor.systemRole];
  const targetRank = SYSTEM_ROLE_RANK[target.systemRole];

  if (targetRank < actorRank) {
    return {
      allowed: false,
      relationship: "UPWARD_OR_OUTSIDE",
      reason: "Cannot assign tasks upward to a higher hierarchy role",
    };
  }

  if (target.managerId === actor.id) {
    return { allowed: true, relationship: "DIRECT_REPORT" };
  }

  if (
    isManagerAncestor(actor.id, target.id, managerByUserId) ||
    accessibleUserIds?.has(target.id)
  ) {
    return { allowed: true, relationship: "SUBTREE" };
  }

  if (
    targetRank > actorRank &&
    actor.primaryCentreId !== null &&
    target.primaryCentreId === actor.primaryCentreId
  ) {
    return { allowed: true, relationship: "LOWER_TIER" };
  }

  if (targetRank === actorRank) {
    const sameCentre =
      actor.primaryCentreId !== null &&
      target.primaryCentreId === actor.primaryCentreId;
    const sameManager =
      actor.managerId !== null && target.managerId === actor.managerId;
    const crossCentreLeadershipPeer =
      (actor.systemRole === "DIRECTOR" || actor.systemRole === "HOD") &&
      target.systemRole === actor.systemRole;

    if (sameCentre || sameManager || crossCentreLeadershipPeer) {
      return { allowed: true, relationship: "PEER" };
    }
  }

  return {
    allowed: false,
    relationship: "UPWARD_OR_OUTSIDE",
    reason: "Selected assignee is outside your peer or lower-hierarchy scope",
  };
}

export interface ExternalApprovalNotification {
  targetUserId: string;
  affectedUserId: string;
  title: string;
  message: string;
}

export interface ExternalAssignmentEvaluation {
  requiresManagerApproval: boolean;
  pendingApproverId: string | null;
  notifications: ExternalApprovalNotification[];
}

/**
 * Evaluates whether a non-self assignment requires the assignee's reporting
 * manager approval (`creatorId !== assignee.managerId`, unless creator is ACADEMIC_HEAD).
 */
export function evaluateExternalAssignmentApproval(params: {
  creatorId: string;
  creatorName: string;
  creatorRole: SystemRole;
  taskTitle: string;
  assignees: Array<{ id: string; name: string; managerId: string | null }>;
  fallbackAcademicHeadId: string | null;
}): ExternalAssignmentEvaluation {
  const {
    creatorId,
    creatorName,
    creatorRole,
    taskTitle,
    assignees,
    fallbackAcademicHeadId,
  } = params;

  if (assignees.length === 0 || creatorRole === "ACADEMIC_HEAD") {
    return {
      requiresManagerApproval: false,
      pendingApproverId: null,
      notifications: [],
    };
  }

  const isSelfTask =
    assignees.length === 1 && assignees[0].id === creatorId;
  if (isSelfTask) {
    return {
      requiresManagerApproval: false,
      pendingApproverId: null,
      notifications: [],
    };
  }

  const externalAssignees = assignees.filter(
    (a) => a.id !== creatorId && a.managerId !== creatorId
  );

  if (externalAssignees.length === 0) {
    return {
      requiresManagerApproval: false,
      pendingApproverId: null,
      notifications: [],
    };
  }

  const groupedByApprover = new Map<
    string,
    Array<{ id: string; name: string }>
  >();

  for (const assignee of externalAssignees) {
    const approverId =
      assignee.managerId && assignee.managerId !== creatorId
        ? assignee.managerId
        : fallbackAcademicHeadId;
    if (!approverId || approverId === creatorId) continue;

    const list = groupedByApprover.get(approverId) ?? [];
    list.push({ id: assignee.id, name: assignee.name });
    groupedByApprover.set(approverId, list);
  }

  const notifications: ExternalApprovalNotification[] = [];
  let primaryApproverId: string | null = null;

  for (const [approverId, targetReports] of groupedByApprover.entries()) {
    if (!primaryApproverId) primaryApproverId = approverId;
    const names = targetReports.map((r) => r.name).join(", ");
    notifications.push({
      targetUserId: approverId,
      affectedUserId: targetReports[0].id,
      title: `Approval Required: "${taskTitle}"`,
      message: `${creatorName} assigned task "${taskTitle}" to ${names} (your direct report). Manager approval is required before it counts toward workload.`,
    });
  }

  return {
    requiresManagerApproval: true,
    pendingApproverId: primaryApproverId,
    notifications,
  };
}

export interface AssignableUserOption {
  id: string;
  employeeCode: string;
  name: string;
  systemRole: SystemRole;
  designation: string | null;
  primaryCentreName: string | null;
  managerId: string | null;
  managerName: string | null;
  relationship: AssignmentRelationship;
  requiresManagerApproval: boolean;
}

const RELATIONSHIP_SORT_ORDER: Record<AssignmentRelationship, number> = {
  DIRECT_REPORT: 0,
  SUBTREE: 1,
  LOWER_TIER: 2,
  PEER: 3,
  SELF: 4,
  UPWARD_OR_OUTSIDE: 5,
};

/**
 * Loads all active users eligible for `actorId` to assign tasks to
 * (self, lower hierarchy, or same-level peers), annotated with reporting manager approval flags.
 */
export async function getAssignableUsersForActor(
  actorId: string
): Promise<AssignableUserOption[]> {
  const [allUsers, accessibleUserIds] = await Promise.all([
    prisma.user.findMany({
      where: { isActive: true },
      select: {
        id: true,
        employeeCode: true,
        name: true,
        systemRole: true,
        designation: true,
        managerId: true,
        primaryCentreId: true,
        primaryCentre: { select: { name: true } },
        manager: { select: { name: true } },
      },
      orderBy: [{ employeeCode: "asc" }],
    }),
    getAccessibleUserIds(actorId),
  ]);

  const actorRaw = allUsers.find((u) => u.id === actorId);
  if (!actorRaw) return [];

  const managerByUserId = new Map<string, string | null>(
    allUsers.map((u) => [u.id, u.managerId])
  );
  const accessibleSet = new Set(accessibleUserIds);

  const actorNode: AssignmentHierarchyNode = {
    id: actorRaw.id,
    name: actorRaw.name,
    employeeCode: actorRaw.employeeCode,
    systemRole: actorRaw.systemRole,
    managerId: actorRaw.managerId,
    primaryCentreId: actorRaw.primaryCentreId,
  };

  const results: AssignableUserOption[] = [];
  for (const u of allUsers) {
    const res = canAssignTarget({
      actor: actorNode,
      target: {
        id: u.id,
        name: u.name,
        employeeCode: u.employeeCode,
        systemRole: u.systemRole,
        managerId: u.managerId,
        primaryCentreId: u.primaryCentreId,
      },
      managerByUserId,
      accessibleUserIds: accessibleSet,
    });
    if (!res.allowed) continue;

    results.push({
      id: u.id,
      employeeCode: u.employeeCode,
      name: u.name,
      systemRole: u.systemRole,
      designation: u.designation,
      primaryCentreName: u.primaryCentre?.name ?? null,
      managerId: u.managerId,
      managerName: u.manager?.name ?? null,
      relationship: res.relationship,
      requiresManagerApproval:
        u.id !== actorId &&
        u.managerId !== actorId &&
        actorRaw.systemRole !== "ACADEMIC_HEAD",
    });
  }

  return results.sort((a, b) => {
    const rDiff =
      RELATIONSHIP_SORT_ORDER[a.relationship] -
      RELATIONSHIP_SORT_ORDER[b.relationship];
    return rDiff !== 0
      ? rDiff
      : a.employeeCode.localeCompare(b.employeeCode);
  });
}
