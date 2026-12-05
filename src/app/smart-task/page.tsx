import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getAccessibleOrgUnitIds } from "@/lib/rbac";
import { getAssignableUsersForActor } from "@/lib/task-assignment";
import { SmartTaskWorkspaceClient } from "@/components/tasks/smart-task-workspace";

export const dynamic = "force-dynamic";

export default async function SmartTaskPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const accessibleOrgUnitIds = await getAccessibleOrgUnitIds(user.id);

  const [orgUnits, assignableUsers, skills, actorRecord] = await Promise.all([
    prisma.orgUnit.findMany({
      where: { id: { in: accessibleOrgUnitIds } },
      select: { id: true, code: true, name: true, type: true },
      orderBy: [{ type: "asc" }, { name: "asc" }],
    }),
    getAssignableUsersForActor(user.id),
    prisma.skill.findMany({
      select: { id: true, name: true, category: true },
      orderBy: [{ category: "asc" }, { name: "asc" }],
    }),
    prisma.user.findUnique({
      where: { id: user.id },
      select: {
        managerId: true,
        manager: { select: { name: true } },
      },
    }),
  ]);

  const managerRulesRaw = actorRecord?.managerId
    ? await prisma.autoApprovalRule.findMany({
        where: { managerId: actorRecord.managerId, autoApprove: true },
        select: { taskType: true },
      })
    : [];

  return (
    <SmartTaskWorkspaceClient
      key={user.id}
      currentUserId={user.id}
      currentUserRole={user.systemRole}
      currentUserManagerName={actorRecord?.manager?.name ?? null}
      managerAutoApprovedTypes={managerRulesRaw.map((r) => r.taskType)}
      orgUnits={orgUnits}
      users={assignableUsers}
      skills={skills}
    />
  );
}
