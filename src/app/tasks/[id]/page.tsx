import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { formatIsoDate } from "@/lib/capacity";
import { prisma } from "@/lib/prisma";
import { getAssignableUsersForActor } from "@/lib/task-assignment";
import { canViewTask, getManagerMap } from "@/lib/task-visibility";
import {
  TaskDetailClient,
  type SerializedTaskDetail,
} from "@/components/tasks/task-detail-client";

export const dynamic = "force-dynamic";

export default async function TaskDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const { id } = await params;
  const task = await prisma.task.findUnique({
    where: { id },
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
        select: { id: true, employeeCode: true, name: true, systemRole: true },
      },
      approvedBy: {
        select: { id: true, employeeCode: true, name: true, systemRole: true },
      },
      pendingApprover: {
        select: { id: true, employeeCode: true, name: true, systemRole: true },
      },
      recommendedUser: {
        select: { id: true, employeeCode: true, name: true },
      },
      requiredSkills: {
        include: { skill: { select: { id: true, name: true, category: true } } },
      },
      auditLogs: {
        include: {
          actor: {
            select: { id: true, employeeCode: true, name: true, systemRole: true },
          },
        },
        orderBy: { createdAt: "asc" },
      },
      timesheets: {
        include: {
          user: { select: { id: true, employeeCode: true, name: true } },
        },
        orderBy: { workDate: "desc" },
      },
    },
  });

  if (!task) {
    notFound();
  }

  const managerByUserId = await getManagerMap();
  const canView = canViewTask({
    viewerId: user.id,
    viewerRole: user.systemRole,
    task: {
      creatorId: task.creatorId,
      assigneeId: task.assigneeId,
      assigneeIds: task.assignees.map((a) => a.userId),
      pendingApproverId: task.pendingApproverId ?? null,
    },
    managerByUserId,
  });

  if (!canView) {
    redirect("/tasks");
  }

  const assignableUsers = await getAssignableUsersForActor(user.id);

  const now = new Date();
  const todayUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );

  const initialTask: SerializedTaskDetail = {
    id: task.id,
    code: task.code,
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    taskType: task.taskType,
    approvalStatus: task.approvalStatus,
    requiresManagerApproval: task.requiresManagerApproval,
    criticalJustification: task.criticalJustification,
    estimatedHours: task.estimatedHours,
    startDate: formatIsoDate(task.startDate),
    dueDate: formatIsoDate(task.dueDate),
    completedAt: task.completedAt ? task.completedAt.toISOString() : null,
    wasRecommended: task.wasRecommended,
    overrideReason: task.overrideReason,
    orgUnit: task.orgUnit,
    assignee: task.assignee,
    assignees: task.assignees.map((a) => ({
      userId: a.userId,
      allocatedHours: a.allocatedHours,
      user: a.user,
    })),
    creator: task.creator,
    approvedBy: task.approvedBy,
    pendingApprover: task.pendingApprover,
    recommendedUser: task.recommendedUser,
    requiredSkills: task.requiredSkills,
    auditLogs: task.auditLogs.map((log) => ({
      id: log.id,
      action: log.action,
      fromValue: log.fromValue,
      toValue: log.toValue,
      note: log.note,
      createdAt: log.createdAt.toISOString(),
      actor: log.actor,
    })),
    timesheets: task.timesheets.map((ts) => ({
      id: ts.id,
      workDate: formatIsoDate(ts.workDate),
      hoursLogged: ts.hoursLogged,
      status: ts.status,
      user: ts.user,
    })),
  };

  return (
    <TaskDetailClient
      key={task.id}
      currentUserId={user.id}
      currentUserRole={user.systemRole}
      todayIso={formatIsoDate(todayUtc)}
      initialTask={initialTask}
      assignableUsers={assignableUsers}
    />
  );
}
