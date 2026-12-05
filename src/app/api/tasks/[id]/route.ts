import { NextResponse } from "next/server";
import {
  AlertSeverity,
  AlertType,
  SystemRole,
  TaskApprovalStatus,
  TaskPriority,
  TaskStatus,
  TaskType,
} from "@prisma/client";
import { z } from "zod";
import { parseDateParam } from "@/lib/capacity";
import {
  canAssignTasksRole,
  isAcademicHead,
  isManagerialRole,
} from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { getAccessibleUserIds, requireAuth } from "@/lib/rbac";
import {
  canAssignTarget,
  evaluateExternalAssignmentApproval,
} from "@/lib/task-assignment";
import {
  evaluateAcademicCoordinatorSameDayClass,
  isSameDayDeadline,
  resolveSameDayEscalationTargets,
  toNotifiedUserSummary,
} from "@/lib/task-escalation";
import { canViewTask, getManagerMap } from "@/lib/task-visibility";
import { isCritical24HourAssignment } from "@/lib/task-meta";
import {
  createLevel2EscalationAlerts,
  createSameDayEscalationAlerts,
} from "@/lib/task-workflows";

const updateTaskSchema = z.object({
  status: z.nativeEnum(TaskStatus).optional(),
  priority: z.nativeEnum(TaskPriority).optional(),
  taskType: z.nativeEnum(TaskType).optional(),
  approvalAction: z.enum(["APPROVE", "REJECT"]).optional(),
  assigneeId: z.string().min(1).nullable().optional(),
  assigneeIds: z.array(z.string().min(1)).optional(),
  dueDate: z.string().min(10).optional(),
  estimatedHours: z.number().positive().max(500).optional(),
  overrideReason: z.string().trim().max(500).nullable().optional(),
  criticalJustification: z.string().trim().max(1000).nullable().optional(),
  note: z.string().trim().max(500).optional(),
});

async function canAccessTask(
  actor: { id: string; systemRole: SystemRole },
  task: {
    orgUnitId: string;
    assigneeId: string | null;
    assignee?: { managerId?: string | null } | null;
    assignees?: Array<{ userId: string; user?: { managerId?: string | null } }>;
    creatorId: string;
    pendingApproverId?: string | null;
  }
): Promise<boolean> {
  const managerByUserId = await getManagerMap();
  return canViewTask({
    viewerId: actor.id,
    viewerRole: actor.systemRole,
    task: {
      creatorId: task.creatorId,
      assigneeId: task.assigneeId,
      assigneeIds: task.assignees?.map((a) => a.userId),
      pendingApproverId: task.pendingApproverId ?? null,
    },
    managerByUserId,
  });
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const { id } = await context.params;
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
    return NextResponse.json({ error: "Task not found" }, { status: 404 });
  }

  const allowed = await canAccessTask(auth.user, task);
  if (!allowed) {
    return NextResponse.json(
      { error: "Forbidden: task is outside your scope" },
      { status: 403 }
    );
  }

  return NextResponse.json({ task });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = updateTaskSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid task update payload" },
      { status: 400 }
    );
  }

  const existing = await prisma.task.findUnique({
    where: { id },
    include: {
      assignee: {
        select: { id: true, name: true, employeeCode: true, managerId: true },
      },
      assignees: {
        include: {
          user: {
            select: { id: true, name: true, employeeCode: true, managerId: true },
          },
        },
        orderBy: { assignedAt: "asc" },
      },
    },
  });

  if (!existing) {
    return NextResponse.json({ error: "Task not found" }, { status: 404 });
  }

  const allowed = await canAccessTask(auth.user, existing);
  if (!allowed) {
    return NextResponse.json(
      { error: "Forbidden: task is outside your scope" },
      { status: 403 }
    );
  }

  const data = parsed.data;
  const isDirectAssigneeManager =
    existing.assignee?.managerId === auth.user.id ||
    existing.assignees.some((a) => a.user.managerId === auth.user.id);
  const isDesignatedApprover =
    existing.pendingApproverId === auth.user.id || isDirectAssigneeManager;

  // Contributors may update task status or reassign tasks they created; non-managers cannot mutate admin fields or approve
  if (
    !canAssignTasksRole(auth.user.systemRole) &&
    (data.priority !== undefined ||
      data.taskType !== undefined ||
      (data.approvalAction !== undefined && !isDesignatedApprover) ||
      ((data.assigneeId !== undefined || data.assigneeIds !== undefined) &&
        existing.creatorId !== auth.user.id) ||
      data.dueDate !== undefined ||
      data.estimatedHours !== undefined ||
      data.overrideReason !== undefined ||
      data.criticalJustification !== undefined)
  ) {
    return NextResponse.json(
      {
        error:
          "Forbidden: Contributors can only update task status or reassign tasks they created",
      },
      { status: 403 }
    );
  }

  if (
    data.approvalAction &&
    !isAcademicHead(auth.user.systemRole) &&
    !isDesignatedApprover &&
    !(isManagerialRole(auth.user.systemRole) && !existing.requiresManagerApproval)
  ) {
    return NextResponse.json(
      {
        error:
          "Forbidden: only the assignee's reporting manager or Academic Head can approve or reject this assignment",
      },
      { status: 403 }
    );
  }

  if (
    data.approvalAction &&
    existing.approvalStatus === TaskApprovalStatus.PENDING_APPROVAL &&
    existing.creatorId === auth.user.id &&
    !isAcademicHead(auth.user.systemRole)
  ) {
    return NextResponse.json(
      { error: "Forbidden: you cannot approve your own created task" },
      { status: 403 }
    );
  }

  let parsedDueDate: Date | undefined;
  if (data.dueDate !== undefined) {
    const dt = parseDateParam(data.dueDate);
    if (!dt) {
      return NextResponse.json(
        { error: "Invalid dueDate (expected YYYY-MM-DD)" },
        { status: 400 }
      );
    }
    if (dt.getTime() < existing.startDate.getTime()) {
      return NextResponse.json(
        { error: "Due date cannot be earlier than start date" },
        { status: 400 }
      );
    }
    parsedDueDate = dt;
  }

  const hasAssigneeUpdate =
    data.assigneeIds !== undefined || data.assigneeId !== undefined;
  const nextAssigneeIds = hasAssigneeUpdate
    ? Array.from(
        new Set(
          (data.assigneeIds !== undefined
            ? data.assigneeIds
            : data.assigneeId
              ? [data.assigneeId]
              : []
          ).filter(Boolean)
        )
      )
    : null;

  let externalApprovalEval:
    | ReturnType<typeof evaluateExternalAssignmentApproval>
    | null = null;

  const existingAssigneeIdsForCheck =
    existing.assignees.length > 0
      ? existing.assignees.map((a) => a.userId)
      : existing.assigneeId
        ? [existing.assigneeId]
        : [];
  const resultingAssigneeIds = nextAssigneeIds ?? existingAssigneeIdsForCheck;
  const resultingDueDate = parsedDueDate ?? existing.dueDate;
  const resultingTaskType = data.taskType ?? existing.taskType;
  const dueDateChanged =
    Boolean(parsedDueDate) &&
    parsedDueDate!.getTime() !== existing.dueDate.getTime();
  const assigneesAdded =
    nextAssigneeIds !== null &&
    nextAssigneeIds.some((uid) => !existingAssigneeIdsForCheck.includes(uid));
  const taskTypeChanged =
    data.taskType !== undefined && data.taskType !== existing.taskType;
  const isNowSameDay =
    data.approvalAction === undefined &&
    isSameDayDeadline({
      startDate: existing.startDate,
      dueDate: resultingDueDate,
    });
  const triggerSameDayWorkflow =
    isNowSameDay &&
    (dueDateChanged ||
      existing.priority !== TaskPriority.CRITICAL ||
      taskTypeChanged ||
      assigneesAdded);

  const shouldLoadUsers =
    (nextAssigneeIds && nextAssigneeIds.length > 0) ||
    isNowSameDay ||
    data.approvalAction === undefined;

  const allActiveUsers = shouldLoadUsers
    ? await prisma.user.findMany({
        where: { isActive: true },
        select: {
          id: true,
          employeeCode: true,
          name: true,
          systemRole: true,
          designation: true,
          managerId: true,
          primaryCentreId: true,
        },
      })
    : [];

  const userById = new Map(allActiveUsers.map((u) => [u.id, u]));
  const actorNode = userById.get(auth.user.id) ?? null;
  const creatorNode = userById.get(existing.creatorId) ?? actorNode;

  if (nextAssigneeIds && nextAssigneeIds.length > 0) {
    const accessibleUserIds = await getAccessibleUserIds(auth.user.id);
    const managerByUserId = new Map<string, string | null>(
      allActiveUsers.map((u) => [u.id, u.managerId])
    );
    const accessibleSet = new Set(accessibleUserIds);

    if (actorNode) {
      for (const uid of nextAssigneeIds) {
        const target = userById.get(uid);
        if (!target) {
          return NextResponse.json(
            { error: "Selected assignee does not exist or is inactive" },
            { status: 400 }
          );
        }
        const check = canAssignTarget({
          actor: actorNode,
          target,
          managerByUserId,
          accessibleUserIds: accessibleSet,
        });
        if (!check.allowed) {
          return NextResponse.json(
            { error: `Forbidden: ${check.reason}` },
            { status: 403 }
          );
        }
      }
    }

    const fallbackAcademicHeadId =
      allActiveUsers.find((u) => u.systemRole === SystemRole.ACADEMIC_HEAD)
        ?.id ?? null;

    externalApprovalEval = evaluateExternalAssignmentApproval({
      creatorId: auth.user.id,
      creatorName: actorNode?.name ?? auth.user.name,
      creatorRole: auth.user.systemRole,
      taskTitle: existing.title,
      assignees: nextAssigneeIds
        .map((uid) => userById.get(uid))
        .filter((u): u is NonNullable<typeof u> => Boolean(u))
        .map((u) => ({ id: u.id, name: u.name, managerId: u.managerId })),
      fallbackAcademicHeadId,
    });
  }

  const resultingAssigneeUsers = resultingAssigneeIds
    .map((uid) => userById.get(uid))
    .filter((u): u is NonNullable<typeof u> => Boolean(u));

  const effectiveCreatorForCoordRule =
    actorNode?.systemRole === "ACADEMIC_COORDINATOR"
      ? actorNode
      : creatorNode;

  const coordClassEval =
    triggerSameDayWorkflow && effectiveCreatorForCoordRule
      ? evaluateAcademicCoordinatorSameDayClass({
          creator: effectiveCreatorForCoordRule,
          taskType: resultingTaskType,
          isSameDay: true,
          assignees: resultingAssigneeUsers,
          activeUsers: allActiveUsers,
        })
      : { requiresHodApproval: false, hodApprover: null };

  const sameDayEscalationTargets =
    triggerSameDayWorkflow && (actorNode ?? creatorNode)
      ? resolveSameDayEscalationTargets({
          creator: effectiveCreatorForCoordRule ?? actorNode ?? creatorNode!,
          taskType: resultingTaskType,
          assignees: resultingAssigneeUsers,
          activeUsers: allActiveUsers,
          hodApprover: coordClassEval.hodApprover,
        })
      : [];

  const resultingPriority = isNowSameDay
    ? TaskPriority.CRITICAL
    : (data.priority ?? existing.priority);
  const autoCritical = triggerSameDayWorkflow;

  const isSelfAssignedResult =
    resultingAssigneeIds.length === 1 &&
    resultingAssigneeIds[0] === auth.user.id;
  const wasAlreadyCritical = isCritical24HourAssignment({
    actorRole: auth.user.systemRole,
    priority: existing.priority,
    startDate: existing.startDate,
    dueDate: existing.dueDate,
    isSelfAssigned:
      existingAssigneeIdsForCheck.length === 1 &&
      existingAssigneeIdsForCheck[0] === auth.user.id,
    hasAssignees: existingAssigneeIdsForCheck.length > 0,
  });
  const isNowCritical =
    !isNowSameDay &&
    isCritical24HourAssignment({
      actorRole: auth.user.systemRole,
      priority: resultingPriority,
      startDate: existing.startDate,
      dueDate: resultingDueDate,
      isSelfAssigned: isSelfAssignedResult,
      hasAssignees: resultingAssigneeIds.length > 0,
    });
  const triggerNewEscalation =
    data.approvalAction === undefined &&
    isNowCritical &&
    (!wasAlreadyCritical || assigneesAdded);
  const resolvedJustification =
    data.criticalJustification?.trim() || existing.criticalJustification || null;

  if (triggerNewEscalation && !resolvedJustification) {
    return NextResponse.json(
      {
        error:
          "Reason / justification is required when assigning a High or Critical priority task due within 24 hours",
      },
      { status: 400 }
    );
  }

  const actorMeta = triggerNewEscalation
    ? await prisma.user.findUnique({
        where: { id: auth.user.id },
        select: { id: true, name: true, managerId: true },
      })
    : null;

  const updated = await prisma.$transaction(async (tx) => {
    const updatePayload: {
      status?: TaskStatus;
      completedAt?: Date | null;
      priority?: TaskPriority;
      taskType?: TaskType;
      approvalStatus?: TaskApprovalStatus;
      requiresManagerApproval?: boolean;
      pendingApproverId?: string | null;
      approvedById?: string | null;
      approvedAt?: Date | null;
      criticalJustification?: string | null;
      assigneeId?: string | null;
      dueDate?: Date;
      estimatedHours?: number;
      overrideReason?: string | null;
    } = {};

    if (data.status !== undefined && data.status !== existing.status) {
      updatePayload.status = data.status;
      if (data.status === TaskStatus.COMPLETED) {
        updatePayload.completedAt = new Date();
      } else if (existing.status === TaskStatus.COMPLETED) {
        updatePayload.completedAt = null;
      }
    }

    if (isNowSameDay && existing.priority !== TaskPriority.CRITICAL) {
      updatePayload.priority = TaskPriority.CRITICAL;
    } else if (data.priority !== undefined && data.priority !== existing.priority) {
      updatePayload.priority = data.priority;
    }

    if (data.taskType !== undefined && data.taskType !== existing.taskType) {
      updatePayload.taskType = data.taskType;
    }

    if (data.approvalAction !== undefined) {
      const nextApprovalStatus =
        data.approvalAction === "APPROVE"
          ? TaskApprovalStatus.APPROVED
          : TaskApprovalStatus.REJECTED;
      if (nextApprovalStatus !== existing.approvalStatus) {
        updatePayload.approvalStatus = nextApprovalStatus;
        updatePayload.approvedById = auth.user.id;
        updatePayload.approvedAt = new Date();
        updatePayload.pendingApproverId = null;
      }
    }

    if (
      data.criticalJustification !== undefined &&
      data.criticalJustification?.trim() !== existing.criticalJustification
    ) {
      updatePayload.criticalJustification =
        data.criticalJustification?.trim() || null;
    }

    const existingAssigneeIds =
      existing.assignees.length > 0
        ? existing.assignees.map((a) => a.userId)
        : existing.assigneeId
          ? [existing.assigneeId]
          : [];
    const assigneesChanged =
      nextAssigneeIds !== null &&
      (nextAssigneeIds.length !== existingAssigneeIds.length ||
        nextAssigneeIds.some((uid, idx) => existingAssigneeIds[idx] !== uid));

    if (
      coordClassEval.requiresHodApproval &&
      coordClassEval.hodApprover &&
      (dueDateChanged || taskTypeChanged || assigneesChanged || existing.approvalStatus !== TaskApprovalStatus.APPROVED)
    ) {
      updatePayload.approvalStatus = TaskApprovalStatus.PENDING_APPROVAL;
      updatePayload.requiresManagerApproval = true;
      updatePayload.pendingApproverId = coordClassEval.hodApprover.id;
      updatePayload.approvedById = null;
      updatePayload.approvedAt = null;
      if (assigneesChanged && nextAssigneeIds) {
        updatePayload.assigneeId = nextAssigneeIds[0] ?? null;
      }
    } else if (assigneesChanged && nextAssigneeIds) {
      updatePayload.assigneeId = nextAssigneeIds[0] ?? null;
      if (externalApprovalEval?.requiresManagerApproval) {
        updatePayload.approvalStatus = TaskApprovalStatus.PENDING_APPROVAL;
        updatePayload.requiresManagerApproval = true;
        updatePayload.pendingApproverId =
          externalApprovalEval.pendingApproverId;
        updatePayload.approvedById = null;
        updatePayload.approvedAt = null;
      } else if (
        nextAssigneeIds.length > 0 &&
        !(nextAssigneeIds.length === 1 && nextAssigneeIds[0] === auth.user.id)
      ) {
        updatePayload.approvalStatus = TaskApprovalStatus.APPROVED;
        updatePayload.requiresManagerApproval = false;
        updatePayload.pendingApproverId = null;
        updatePayload.approvedById = auth.user.id;
        updatePayload.approvedAt = new Date();
      }
    }

    if (
      parsedDueDate &&
      parsedDueDate.getTime() !== existing.dueDate.getTime()
    ) {
      updatePayload.dueDate = parsedDueDate;
    }

    if (
      data.estimatedHours !== undefined &&
      data.estimatedHours !== existing.estimatedHours
    ) {
      updatePayload.estimatedHours = data.estimatedHours;
    }

    if (data.overrideReason !== undefined) {
      updatePayload.overrideReason = data.overrideReason;
    }

    if (Object.keys(updatePayload).length > 0) {
      await tx.task.update({
        where: { id },
        data: updatePayload,
      });
    }

    const effectiveHours = updatePayload.estimatedHours ?? existing.estimatedHours;

    if (assigneesChanged && nextAssigneeIds) {
      await tx.taskAssignee.deleteMany({ where: { taskId: id } });
      if (nextAssigneeIds.length > 0) {
        const allocatedHours =
          Math.round((effectiveHours / nextAssigneeIds.length) * 100) / 100;
        await tx.taskAssignee.createMany({
          data: nextAssigneeIds.map((userId) => ({
            taskId: id,
            userId,
            allocatedHours,
          })),
        });
      }
    } else if (
      updatePayload.estimatedHours !== undefined &&
      existingAssigneeIds.length > 0
    ) {
      const allocatedHours =
        Math.round((effectiveHours / existingAssigneeIds.length) * 100) / 100;
      await tx.taskAssignee.updateMany({
        where: { taskId: id },
        data: { allocatedHours },
      });
    }

    // Write granular TaskAuditLog entries
    if (updatePayload.status !== undefined) {
      await tx.taskAuditLog.create({
        data: {
          taskId: id,
          actorId: auth.user.id,
          action: "STATUS_CHANGED",
          fromValue: { status: existing.status },
          toValue: { status: updatePayload.status },
          note:
            data.note ||
            `Status changed from ${existing.status} to ${updatePayload.status}`,
        },
      });
    }

    if (assigneesChanged && nextAssigneeIds) {
      const nextAssignees =
        nextAssigneeIds.length > 0
          ? await tx.user.findMany({
              where: { id: { in: nextAssigneeIds } },
              select: { id: true, name: true, employeeCode: true },
            })
          : [];
      const allocatedHours =
        nextAssigneeIds.length > 0
          ? Math.round((effectiveHours / nextAssigneeIds.length) * 100) / 100
          : 0;
      const isOverride =
        Boolean(existing.recommendedUserId) &&
        !nextAssigneeIds.includes(existing.recommendedUserId!) &&
        Boolean(data.overrideReason);

      const previousNames =
        existing.assignees.length > 0
          ? existing.assignees.map((a) => a.user.name)
          : existing.assignee
            ? [existing.assignee.name]
            : [];

      await tx.taskAuditLog.create({
        data: {
          taskId: id,
          actorId: auth.user.id,
          action: isOverride ? "SMART_OVERRIDE" : "ASSIGNED",
          fromValue: {
            assigneeIds: existingAssigneeIds,
            assigneeNames: previousNames,
          },
          toValue: {
            assigneeIds: nextAssigneeIds,
            assigneeNames: nextAssignees.map((u) => u.name),
            allocatedHoursPerAssignee: allocatedHours,
          },
          note: isOverride
            ? `Smart override: ${data.overrideReason}`
            : nextAssignees.length > 1
              ? `Assigned to ${nextAssignees.length} members (${nextAssignees
                  .map((u) => u.name)
                  .join(", ")}) · ${allocatedHours}h each`
              : nextAssignees.length === 1
                ? `Reassigned to ${nextAssignees[0].name}`
                : "Unassigned task",
        },
      });
    }

    if (
      assigneesChanged &&
      externalApprovalEval?.requiresManagerApproval &&
      externalApprovalEval.notifications.length > 0
    ) {
      const extraNotes = coordClassEval.requiresHodApproval
        ? externalApprovalEval.notifications.filter(
            (n) => n.targetUserId !== coordClassEval.hodApprover?.id
          )
        : externalApprovalEval.notifications;
      if (extraNotes.length > 0) {
        await tx.alert.createMany({
          data: extraNotes.map((n) => ({
            type: AlertType.EXTERNAL_TASK_APPROVAL,
            severity: AlertSeverity.WARNING,
            title: n.title,
            message: n.message,
            targetUserId: n.targetUserId,
            actorId: auth.user.id,
            affectedUserId: n.affectedUserId,
            taskId: id,
          })),
        });
      }
    }

    if (data.approvalAction !== undefined && updatePayload.approvalStatus !== undefined) {
      await tx.alert.updateMany({
        where: {
          taskId: id,
          type: AlertType.EXTERNAL_TASK_APPROVAL,
          isResolved: false,
        },
        data: {
          isRead: true,
          isResolved: true,
          resolvedAt: new Date(),
        },
      });

      await tx.taskAuditLog.create({
        data: {
          taskId: id,
          actorId: auth.user.id,
          action:
            updatePayload.approvalStatus === TaskApprovalStatus.APPROVED
              ? "TASK_APPROVED"
              : "TASK_REJECTED",
          fromValue: { approvalStatus: existing.approvalStatus },
          toValue: { approvalStatus: updatePayload.approvalStatus },
          note:
            data.note ||
            (updatePayload.approvalStatus === TaskApprovalStatus.APPROVED
              ? existing.requiresManagerApproval
                ? "Manager approved external task assignment"
                : "Approved self-created task"
              : existing.requiresManagerApproval
                ? "Manager rejected external task assignment"
                : "Rejected self-created task"),
        },
      });
    }

    if (triggerSameDayWorkflow && (actorNode ?? creatorNode)) {
      await createSameDayEscalationAlerts({
        tx,
        actor: effectiveCreatorForCoordRule ?? actorNode ?? creatorNode!,
        taskId: id,
        taskCode: existing.code,
        taskTitle: existing.title,
        taskType: resultingTaskType,
        dueDate: resultingDueDate,
        assignees: resultingAssigneeUsers.map((u) => ({ id: u.id, name: u.name })),
        targets: sameDayEscalationTargets,
        requiresHodApproval: coordClassEval.requiresHodApproval,
        hodApprover: coordClassEval.hodApprover,
        justification: resolvedJustification,
        originalPriority: existing.priority,
      });
    } else if (triggerNewEscalation && resolvedJustification) {
      await tx.taskAuditLog.create({
        data: {
          taskId: id,
          actorId: auth.user.id,
          action: "LEVEL_2_ESCALATION",
          toValue: {
            priority: resultingPriority,
            justification: resolvedJustification,
          },
          note: `Level-2 critical 24h escalation triggered. Reason: ${resolvedJustification}`,
        },
      });

      await createLevel2EscalationAlerts({
        tx,
        actor: {
          id: auth.user.id,
          name: actorMeta?.name ?? auth.user.name,
          managerId: actorMeta?.managerId ?? null,
        },
        taskId: id,
        taskCode: existing.code,
        taskTitle: existing.title,
        assigneeIds: resultingAssigneeIds,
        justification: resolvedJustification,
      });
    }

    const otherFrom: Record<string, unknown> = {};
    const otherTo: Record<string, unknown> = {};
    if (updatePayload.priority !== undefined) {
      otherFrom.priority = existing.priority;
      otherTo.priority = updatePayload.priority;
    }
    if (updatePayload.taskType !== undefined) {
      otherFrom.taskType = existing.taskType;
      otherTo.taskType = updatePayload.taskType;
    }
    if (updatePayload.dueDate !== undefined) {
      otherFrom.dueDate = existing.dueDate.toISOString().slice(0, 10);
      otherTo.dueDate = updatePayload.dueDate.toISOString().slice(0, 10);
    }
    if (updatePayload.estimatedHours !== undefined) {
      otherFrom.estimatedHours = existing.estimatedHours;
      otherTo.estimatedHours = updatePayload.estimatedHours;
    }

    if (Object.keys(otherTo).length > 0) {
      await tx.taskAuditLog.create({
        data: {
          taskId: id,
          actorId: auth.user.id,
          action: "UPDATED",
          fromValue: otherFrom as object,
          toValue: otherTo as object,
          note:
            data.note ||
            `Updated ${Object.keys(otherTo).join(", ")}`,
        },
      });
    }

    return tx.task.findUniqueOrThrow({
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
  });

  return NextResponse.json({
    task: updated,
    autoCritical,
    requiresHodApproval: coordClassEval.requiresHodApproval,
    hodApprover: coordClassEval.hodApprover
      ? toNotifiedUserSummary(coordClassEval.hodApprover)
      : null,
    notifiedUsers: sameDayEscalationTargets.map(toNotifiedUserSummary),
  });
}
