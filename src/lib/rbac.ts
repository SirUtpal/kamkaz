import { NextResponse } from "next/server";
import { OrgUnitType, type SystemRole } from "@prisma/client";
import { getCurrentUser, type CurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  getPermissionsForRole,
  hasPermission,
  isAcademicHead,
  isContributorOnlyRole,
  ROLE_PERMISSIONS,
  type Permission,
} from "@/lib/permissions";

export {
  getPermissionsForRole,
  hasPermission,
  ROLE_PERMISSIONS,
  type Permission,
};

export type AuthResult =
  | { user: CurrentUser; error: null }
  | { user: null; error: NextResponse };

/**
 * Verifies the active session for API routes and optionally enforces allowed SystemRoles.
 */
export async function requireAuth(
  allowedRoles?: SystemRole[]
): Promise<AuthResult> {
  const user = await getCurrentUser();
  if (!user) {
    return {
      user: null,
      error: NextResponse.json(
        { error: "Unauthorized: authentication required" },
        { status: 401 }
      ),
    };
  }

  if (
    allowedRoles &&
    allowedRoles.length > 0 &&
    !allowedRoles.includes(user.systemRole)
  ) {
    return {
      user: null,
      error: NextResponse.json(
        { error: "Forbidden: insufficient role permissions" },
        { status: 403 }
      ),
    };
  }

  return { user, error: null };
}

/**
 * Resolves all OrgUnit IDs visible to `userId` based on systemRole, ledOrgUnits,
 * recursive OrgUnit parent-child relations, and TeamMemberships.
 */
export async function getAccessibleOrgUnitIds(
  userId: string
): Promise<string[]> {
  const [user, allOrgUnits] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        systemRole: true,
        primaryCentreId: true,
        isActive: true,
        ledOrgUnits: { select: { id: true } },
        memberships: { select: { orgUnitId: true } },
      },
    }),
    prisma.orgUnit.findMany({
      select: {
        id: true,
        code: true,
        parentId: true,
        type: true,
        lead: { select: { systemRole: true } },
      },
    }),
  ]);

  if (!user || !user.isActive) return [];

  if (isAcademicHead(user.systemRole)) {
    return allOrgUnits.map((unit) => unit.id);
  }

  if (isContributorOnlyRole(user.systemRole)) {
    return Array.from(new Set(user.memberships.map((m) => m.orgUnitId)));
  }

  // DIRECTOR, HOD, ACADEMIC_COORDINATOR: BFS downward from led units + direct memberships
  const childrenByParent = new Map<string, string[]>();
  for (const unit of allOrgUnits) {
    if (!unit.parentId) continue;
    const list = childrenByParent.get(unit.parentId) ?? [];
    list.push(unit.id);
    childrenByParent.set(unit.parentId, list);
  }

  const extraSeeds: string[] = [];
  if (user.systemRole === "DIRECTOR" && user.primaryCentreId) {
    extraSeeds.push(user.primaryCentreId);
  } else if (
    user.systemRole === "ACADEMIC_COORDINATOR" &&
    user.primaryCentreId
  ) {
    for (const unit of allOrgUnits) {
      if (
        unit.parentId === user.primaryCentreId &&
        (unit.lead?.systemRole === "HOD" || unit.code.includes("-BTECH"))
      ) {
        extraSeeds.push(unit.id);
      }
    }
  }

  const visited = new Set<string>();
  const queue: string[] = [
    ...user.ledOrgUnits.map((u) => u.id),
    ...user.memberships.map((m) => m.orgUnitId),
    ...extraSeeds,
  ];

  while (queue.length > 0) {
    const currentId = queue.shift()!;
    if (visited.has(currentId)) continue;
    visited.add(currentId);
    const children = childrenByParent.get(currentId) ?? [];
    for (const childId of children) {
      if (!visited.has(childId)) {
        queue.push(childId);
      }
    }
  }

  return Array.from(visited);
}

/**
 * Resolves all User IDs visible to `userId` based on systemRole, reporting lines
 * (managerId recursion), and accessible OrgUnit team memberships.
 */
export async function getAccessibleUserIds(userId: string): Promise<string[]> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, systemRole: true, isActive: true },
  });

  if (!user || !user.isActive) return [];

  if (isContributorOnlyRole(user.systemRole)) {
    return [user.id];
  }

  const allActiveUsers = await prisma.user.findMany({
    where: { isActive: true },
    select: { id: true, managerId: true, primaryCentreId: true },
  });

  if (isAcademicHead(user.systemRole)) {
    return allActiveUsers.map((u) => u.id);
  }

  const accessibleOrgIds = await getAccessibleOrgUnitIds(userId);
  const accessibleOrgSet = new Set(accessibleOrgIds);

  const [memberships, accessibleCentres] = await Promise.all([
    prisma.teamMembership.findMany({
      where: { orgUnitId: { in: accessibleOrgIds } },
      select: { userId: true },
    }),
    prisma.orgUnit.findMany({
      where: { id: { in: accessibleOrgIds }, type: OrgUnitType.CENTRE },
      select: { id: true },
    }),
  ]);

  const centreSet = new Set(accessibleCentres.map((c) => c.id));
  const activeUserSet = new Set(allActiveUsers.map((u) => u.id));
  const accessibleUsers = new Set<string>([user.id]);

  // 1. Direct & indirect reports via managerId reporting line
  const reportsByManager = new Map<string, string[]>();
  for (const u of allActiveUsers) {
    if (!u.managerId) continue;
    const list = reportsByManager.get(u.managerId) ?? [];
    list.push(u.id);
    reportsByManager.set(u.managerId, list);
  }

  const queue: string[] = [user.id];
  while (queue.length > 0) {
    const mgrId = queue.shift()!;
    const reports = reportsByManager.get(mgrId) ?? [];
    for (const reportId of reports) {
      if (!accessibleUsers.has(reportId)) {
        accessibleUsers.add(reportId);
        queue.push(reportId);
      }
    }
  }

  // 2. Members of accessible OrgUnits
  for (const m of memberships) {
    if (activeUserSet.has(m.userId)) {
      accessibleUsers.add(m.userId);
    }
  }

  // 3. Directors leading a Centre also see users whose primaryCentre is that Centre
  if (user.systemRole === "DIRECTOR" && centreSet.size > 0) {
    for (const u of allActiveUsers) {
      if (u.primaryCentreId && accessibleOrgSet.has(u.primaryCentreId)) {
        accessibleUsers.add(u.id);
      }
    }
  }

  return Array.from(accessibleUsers);
}
