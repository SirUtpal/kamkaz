import { redirect } from "next/navigation";
import { TaskApprovalStatus, TaskStatus, TaskType } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { formatIsoDate, getDefaultWeekRange } from "@/lib/capacity";
import { isManagerialRole } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { getAccessibleOrgUnitIds } from "@/lib/rbac";
import { getAssignableUsersForActor } from "@/lib/task-assignment";
import { getTaskVisibilityWhereForUser } from "@/lib/task-visibility";
import {
  TasksWorkspaceClient,
  type SerializedTask,
} from "@/components/tasks/tasks-workspace";

export const dynamic = "force-dynamic";

const ACTIVE_STATUSES: TaskStatus[] = [
  TaskStatus.TODO,
  TaskStatus.IN_PROGRESS,
  TaskStatus.IN_REVIEW,
];

export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<{ create?: string; tab?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const sp = await searchParams;
  const openCreateInitially = sp.create === "1";
  const initialTab = sp.tab === "approvals" ? "approvals" : "tasks";

  const [accessibleOrgUnitIds, scopeWhere] = await Promise.all([
    getAccessibleOrgUnitIds(user.id),
    getTaskVisibilityWhereForUser(user.id, user.systemRole),
  ]);

  const now = new Date();
  const todayUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );
  const { startDate, endDate } = getDefaultWeekRange();

  const [
    tasksRaw,
    orgUnits,
    assignableUsers,
    skills,
    actorRecord,
    myRulesRaw,
  ] = await Promise.all([
    prisma.task.findMany({
      where: scopeWhere,
      include: {
        orgUnit: { select: { id: true, code: true, name: true, type: true } },
        assignee: {
          select: {
            id: true,
            employeeCode: true,
            name: true,
            systemRole: true,
            designation: true,
            managerId: true,
          },
        },
        assignees: {
          include: {
            user: {
              select: {
                id: true,
                employeeCode: true,
                name: true,
                systemRole: true,
                designation: true,
                managerId: true,
              },
            },
          },
          orderBy: { assignedAt: "asc" },
        },
        creator: {
          select: { id: true, employeeCode: true, name: true },
        },
        approvedBy: {
          select: { id: true, employeeCode: true, name: true },
        },
        pendingApprover: {
          select: { id: true, employeeCode: true, name: true },
        },
        requiredSkills: {
          include: { skill: { select: { id: true, name: true, category: true } } },
        },
        _count: { select: { timesheets: true, auditLogs: true } },
      },
      orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }],
    }),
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
    isManagerialRole(user.systemRole)
      ? prisma.autoApprovalRule.findMany({
          where: { managerId: user.id },
          select: { taskType: true, autoApprove: true },
        })
      : Promise.resolve([]),
  ]);

  const managerRulesRaw = actorRecord?.managerId
    ? await prisma.autoApprovalRule.findMany({
        where: { managerId: actorRecord.managerId, autoApprove: true },
        select: { taskType: true },
      })
    : [];

  const myRuleMap = new Map(myRulesRaw.map((r) => [r.taskType, r.autoApprove]));
  const initialAutoApprovalRules = Object.values(TaskType).map((taskType) => ({
    taskType,
    autoApprove: myRuleMap.get(taskType) ?? false,
  }));

  const initialTasks: SerializedTask[] = tasksRaw.map((t) => ({
    id: t.id,
    code: t.code,
    title: t.title,
    description: t.description,
    status: t.status,
    priority: t.priority,
    taskType: t.taskType,
    approvalStatus: t.approvalStatus,
    requiresManagerApproval: t.requiresManagerApproval,
    criticalJustification: t.criticalJustification,
    estimatedHours: t.estimatedHours,
    startDate: formatIsoDate(t.startDate),
    dueDate: formatIsoDate(t.dueDate),
    completedAt: t.completedAt ? t.completedAt.toISOString() : null,
    wasRecommended: t.wasRecommended,
    orgUnit: t.orgUnit,
    assignee: t.assignee,
    assignees: t.assignees.map((a) => ({
      userId: a.userId,
      allocatedHours: a.allocatedHours,
      user: a.user,
    })),
    creator: t.creator,
    approvedBy: t.approvedBy,
    pendingApprover: t.pendingApprover,
    requiredSkills: t.requiredSkills,
    _count: t._count,
  }));

  const initialSummary = {
    total: tasksRaw.length,
    assigned: tasksRaw.filter(
      (t) => Boolean(t.assigneeId) || t.assignees.length > 0
    ).length,
    active: tasksRaw.filter(
      (t) =>
        ACTIVE_STATUSES.includes(t.status) &&
        t.approvalStatus === TaskApprovalStatus.APPROVED
    ).length,
    overdue: tasksRaw.filter(
      (t) =>
        t.dueDate.getTime() < todayUtc.getTime() &&
        t.status !== TaskStatus.COMPLETED &&
        t.status !== TaskStatus.CANCELLED &&
        t.approvalStatus === TaskApprovalStatus.APPROVED
    ).length,
    completed: tasksRaw.filter((t) => t.status === TaskStatus.COMPLETED).length,
    pendingApproval: tasksRaw.filter(
      (t) => t.approvalStatus === TaskApprovalStatus.PENDING_APPROVAL
    ).length,
  };

  return (
    <TasksWorkspaceClient
      key={`${user.id}-${openCreateInitially ? "create" : "list"}-${initialTab}`}
      currentUserId={user.id}
      currentUserRole={user.systemRole}
      currentUserManagerName={actorRecord?.manager?.name ?? null}
      managerAutoApprovedTypes={managerRulesRaw.map((r) => r.taskType)}
      initialAutoApprovalRules={initialAutoApprovalRules}
      todayIso={formatIsoDate(todayUtc)}
      defaultStartDate={formatIsoDate(startDate)}
      defaultDueDate={formatIsoDate(endDate)}
      openCreateInitially={openCreateInitially}
      initialTab={initialTab}
      initialTasks={initialTasks}
      initialSummary={initialSummary}
      orgUnits={orgUnits}
      users={assignableUsers}
      skills={skills}
    />
  );
}
