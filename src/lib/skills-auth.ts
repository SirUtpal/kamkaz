import type { SystemRole } from "@prisma/client";
import { isManagerialRole } from "@/lib/permissions";

export const SKILL_ROLE_RANK: Record<SystemRole, number> = {
  ACADEMIC_HEAD: 1,
  DIRECTOR: 2,
  HOD: 3,
  ACADEMIC_COORDINATOR: 3,
  FACULTY: 4,
  FACILITY_MANAGER: 4,
  SST_MEMBER: 4,
};

export interface SkillManageActor {
  id: string;
  systemRole: SystemRole;
}

export interface SkillManageTarget {
  id: string;
  systemRole: SystemRole;
  managerId?: string | null;
}

/**
 * Evaluates whether `actor` may add, edit, or remove skill tags on `targetUser`:
 * - Self-editing (`targetUser.id === actor.id`): allowed ONLY for `ACADEMIC_HEAD`.
 * - Managing others: allowed for `ACADEMIC_HEAD`, or managerial roles (`DIRECTOR`, `HOD`)
 *   whose target reports directly (`managerId === actor.id`) or sits strictly below them
 *   in `accessibleUserIds` (excluding lateral peers and higher tiers).
 */
export function canManageUserSkills(
  actor: SkillManageActor,
  targetUser: SkillManageTarget,
  accessibleUserIds?: Set<string> | string[]
): boolean {
  if (targetUser.id === actor.id) {
    return actor.systemRole === "ACADEMIC_HEAD";
  }

  if (actor.systemRole === "ACADEMIC_HEAD") {
    return true;
  }

  if (!isManagerialRole(actor.systemRole)) {
    return false;
  }

  if (targetUser.managerId === actor.id) {
    return true;
  }

  if (SKILL_ROLE_RANK[targetUser.systemRole] <= SKILL_ROLE_RANK[actor.systemRole]) {
    return false;
  }

  if (!accessibleUserIds) {
    return false;
  }

  const allowedSet =
    accessibleUserIds instanceof Set
      ? accessibleUserIds
      : new Set(accessibleUserIds);

  return allowedSet.has(targetUser.id);
}

/**
 * Evaluates whether `actor` may update or clear `targetUser`'s work email:
 * - `ACADEMIC_HEAD`: allowed for all users.
 * - `DIRECTOR` / `HOD`: allowed for self, direct reports, or lower-tier subordinates
 *   in `accessibleUserIds`.
 */
export function canManageMemberEmail(
  actor: SkillManageActor,
  targetUser: SkillManageTarget,
  accessibleUserIds?: Set<string> | string[]
): boolean {
  if (actor.systemRole === "ACADEMIC_HEAD") {
    return true;
  }

  if (!isManagerialRole(actor.systemRole)) {
    return false;
  }

  if (targetUser.id === actor.id || targetUser.managerId === actor.id) {
    return true;
  }

  if (SKILL_ROLE_RANK[targetUser.systemRole] <= SKILL_ROLE_RANK[actor.systemRole]) {
    return false;
  }

  if (!accessibleUserIds) {
    return false;
  }

  const allowedSet =
    accessibleUserIds instanceof Set
      ? accessibleUserIds
      : new Set(accessibleUserIds);

  return allowedSet.has(targetUser.id);
}
