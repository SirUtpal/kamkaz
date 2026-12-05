import { redirect } from "next/navigation";
import { OrgUnitType } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import {
  getDefaultWeekRange,
  getScopedCapacityOverview,
} from "@/lib/capacity";
import { isAcademicHead } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { getAccessibleUserIds, hasPermission } from "@/lib/rbac";
import { OrgExplorerClient } from "@/components/org/org-explorer";
import type {
  DirectoryUserRecord,
  RoleDefinitionRecord,
} from "@/components/org/org-modals";

export const dynamic = "force-dynamic";

export default async function OrgPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  if (!hasPermission(user.systemRole, "org:read")) {
    redirect("/");
  }

  const defaultRange = getDefaultWeekRange();
  const accessibleUserIds = await getAccessibleUserIds(user.id);

  const [overview, potentialLeads, centres, directoryUsersRaw, roleDefinitionsRaw, allSkills] =
    await Promise.all([
      getScopedCapacityOverview({
        actorUserId: user.id,
        rangeStart: defaultRange.startDate,
        rangeEnd: defaultRange.endDate,
      }),
      prisma.user.findMany({
        where: { isActive: true },
        select: {
          id: true,
          name: true,
          employeeCode: true,
          systemRole: true,
          designation: true,
        },
        orderBy: { name: "asc" },
      }),
      prisma.orgUnit.findMany({
        where: { type: OrgUnitType.CENTRE },
        select: { id: true, code: true, name: true },
        orderBy: { name: "asc" },
      }),
      prisma.user.findMany({
        where: {
          isActive: true,
          ...(isAcademicHead(user.systemRole)
            ? {}
            : { id: { in: accessibleUserIds } }),
        },
        select: {
          id: true,
          employeeCode: true,
          email: true,
          name: true,
          systemRole: true,
          roleDefinitionId: true,
          roleDefinition: {
            select: {
              id: true,
              code: true,
              name: true,
              basePermission: true,
            },
          },
          specialization: true,
          designation: true,
          isActive: true,
          dailyCapacityHours: true,
          workingDays: true,
          primaryCentreId: true,
          primaryCentre: { select: { id: true, code: true, name: true } },
          managerId: true,
          manager: {
            select: {
              id: true,
              employeeCode: true,
              name: true,
              systemRole: true,
              designation: true,
            },
          },
          memberships: {
            select: {
              id: true,
              orgUnitId: true,
              allocationPercent: true,
              isPrimary: true,
              roleInTeam: true,
              orgUnit: { select: { id: true, code: true, name: true, type: true } },
            },
            orderBy: [{ isPrimary: "desc" }, { allocationPercent: "desc" }],
          },
          skills: {
            select: {
              id: true,
              skillId: true,
              proficiency: true,
              skill: { select: { id: true, name: true, category: true } },
            },
            orderBy: [{ proficiency: "desc" }, { skill: { name: "asc" } }],
          },
        },
        orderBy: { employeeCode: "asc" },
      }),
      prisma.roleDefinition.findMany({
        include: {
          parentRole: {
            select: { id: true, code: true, name: true, basePermission: true },
          },
          _count: { select: { users: true, childRoles: true } },
        },
        orderBy: [{ isSystem: "desc" }, { createdAt: "asc" }],
      }),
      prisma.skill.findMany({
        select: { id: true, name: true, category: true },
        orderBy: [{ category: "asc" }, { name: "asc" }],
      }),
    ]);

  const defaultRangeIso = {
    startDate: defaultRange.startDate.toISOString().slice(0, 10),
    endDate: defaultRange.endDate.toISOString().slice(0, 10),
  };

  const initialDirectoryUsers: DirectoryUserRecord[] = directoryUsersRaw;
  const initialRoleDefinitions: RoleDefinitionRecord[] = roleDefinitionsRaw;

  return (
    <OrgExplorerClient
      key={user.id}
      initialRange={overview?.range ?? defaultRangeIso}
      defaultRange={defaultRangeIso}
      initialTree={overview?.roots ?? []}
      initialMembersByUnitId={
        overview ? Object.fromEntries(overview.membersByUnitId.entries()) : {}
      }
      initialDirectoryUsers={initialDirectoryUsers}
      initialRoleDefinitions={initialRoleDefinitions}
      initialSkills={allSkills}
      accessibleUserIds={accessibleUserIds}
      centres={centres}
      potentialLeads={potentialLeads}
      userRole={user.systemRole}
      currentUserId={user.id}
    />
  );
}
