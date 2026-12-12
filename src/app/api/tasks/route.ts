import { NextResponse } from "next/server";
import {
  AlertSeverity,
  AlertType,
  Prisma,
  SystemRole,
  TaskApprovalStatus,
  TaskPriority,
  TaskStatus,
  TaskType,
} from "@prisma/client";
import { z } from "zod";
import { parseDateParam } from "@/lib/capacity";
import {
  sendTaskAssignmentInvite,
  summarizeEmailNotifications,
} from "@/lib/mailer";
import { isContributorOnlyRole } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import {
  getAccessibleOrgUnitIds,
  getAccessibleUserIds,
  requireAuth,
} from "@/lib/rbac";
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
import { getTaskVisibilityWhereForUser } from "@/lib/task-visibility";
import { isCritical24HourAssignment } from "@/lib/task-meta";
import {
  buildAutoApprovalAuditNote,
  createLevel2EscalationAlerts,
  createSameDayEscalationAlerts,
  resolveInitialTaskApproval,
} from "@/lib/task-workflows";

const ACTIVE_STATUSES: TaskStatus[] = [
  TaskStatus.TODO,
  TaskStatus.IN_PROGRESS,
  TaskStatus.IN_REVIEW,
];

const createTaskSchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters").max(160),
  description: z.string().trim().max(2000).optional().nullable(),
  orgUnitId: z.string().min(1, "Org Unit is required"),
  taskType: z.nativeEnum(TaskType),
  priority: z.nativeEnum(TaskPriority).default(TaskPriority.MEDIUM),
  estimatedHours: z.number().positive("Estimated hours must be > 0").max(500),
  startDate: z.string().min(10, "Start date is required"),
  dueDate: z.string().min(10, "Due date is required"),
  assigneeId: z.string().min(1).optional().nullable(),
  assigneeIds: z.array(z.string().min(1)).optional(),
  criticalJustification: z.string().trim().max(1000).optional().nullable(),
  requiredSkills: z
    .array(
      z.object({
        skillId: z.string().min(1),
        minProficiency: z.number().int().min(1).max(5).default(2),
      })
    )
    .optional()
    .default([]),
  wasRecommended: z.boolean().optional().default(false),
  recommendedUserId: z.string().min(1).optional().nullable(),
  overrideReason: z.string().trim().max(500).optional().nullable(),
});

async function expandOrgSubtreeIds(
  rootId: string,
  accessibleOrgUnitIds: string[]
): Promise<string[]> {
  const units = await prisma.orgUnit.findMany({
    where: { id: { in: accessibleOrgUnitIds } },
    select: { id: true, parentId: true },
  });
  const childrenMap = new Map<string, string[]>();
  for (const u of units) {
    if (!u.parentId) continue;
    const list = childrenMap.get(u.parentId) ?? [];
    list.push(u.id);
    childrenMap.set(u.parentId, list);
  }
  const result = new Set<string>();
  const queue = [rootId];
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (result.has(id)) continue;
    result.add(id);
    for (const child of childrenMap.get(id) ?? []) {
      if (!result.has(child)) queue.push(child);
    }
  }
  return Array.from(result);
}

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const { searchParams } = new URL(request.url);
  const statusParam = searchParams.get("status");
  const priorityParam = searchParams.get("priority");
  const taskTypeParam = searchParams.get("taskType");
  const approvalStatusParam = searchParams.get("approvalStatus");
  const orgUnitIdParam = searchParams.get("orgUnitId");
  const assigneeIdParam = searchParams.get("assigneeId");
  const overdueOnly = searchParams.get("overdueOnly") === "true";
  const search = searchParams.get("search")?.trim() ?? "";

  const [accessibleOrgUnitIds, baseScopeWhere] = await Promise.all([
    getAccessibleOrgUnitIds(auth.user.id),
    getTaskVisibilityWhereForUser(auth.user.id, auth.user.systemRole),
  ]);

  if (orgUnitIdParam && !accessibleOrgUnitIds.includes(orgUnitIdParam)) {
    return NextResponse.json(
      { error: "Forbidden: requested orgUnitId is outside your scope" },
      { status: 403 }
    );
  }

  const baseFilters: Prisma.TaskWhereInput[] = [baseScopeWhere];

  if (orgUnitIdParam) {
    const subtreeIds = await expandOrgSubtreeIds(
      orgUnitIdParam,
      accessibleOrgUnitIds
    );
    baseFilters.push({ orgUnitId: { in: subtreeIds } });
  }

  if (assigneeIdParam) {
    baseFilters.push({
      OR: [
        { assigneeId: assigneeIdParam },
        { assignees: { some: { userId: assigneeIdParam } } },
      ],
    });
  }

  if (
    priorityParam &&
    Object.values(TaskPriority).includes(priorityParam as TaskPriority)
  ) {
    baseFilters.push({ priority: priorityParam as TaskPriority });
  }

  if (
    taskTypeParam &&
    Object.values(TaskType).includes(taskTypeParam as TaskType)
  ) {
    baseFilters.push({ taskType: taskTypeParam as TaskType });
  }

  if (search) {
    baseFilters.push({
      OR: [
        { code: { contains: search, mode: "insensitive" } },
        { title: { contains: search, mode: "insensitive" } },
      ],
    });
  }

  const now = new Date();
  const todayUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );

  const fullFilters = [...baseFilters];
  if (
    approvalStatusParam &&
    Object.values(TaskApprovalStatus).includes(
      approvalStatusParam as TaskApprovalStatus
    )
  ) {
    fullFilters.push({
      approvalStatus: approvalStatusParam as TaskApprovalStatus,
    });
  }
  if (
    statusParam &&
    Object.values(TaskStatus).includes(statusParam as TaskStatus)
  ) {
    fullFilters.push({ status: statusParam as TaskStatus });
  }

  if (overdueOnly) {
    fullFilters.push({
      dueDate: { lt: todayUtc },
      status: { notIn: [TaskStatus.COMPLETED, TaskStatus.CANCELLED] },
    });
  }

  const baseWhere: Prisma.TaskWhereInput =
    baseFilters.length === 1 ? baseFilters[0] : { AND: baseFilters };
  const listWhere: Prisma.TaskWhereInput =
    fullFilters.length === 1 ? fullFilters[0] : { AND: fullFilters };

  const [tasks, summaryRows] = await Promise.all([
    prisma.task.findMany({
      where: listWhere,
      include: {
        orgUnit: { select: { id: true, code: true, name: true, type: true } },
        assignee: {
          select: {
            id: true,
            employeeCode: true,
            name: true,
            systemRole: true,
            designation: true,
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
    prisma.task.findMany({
      where: baseWhere,
      select: {
        status: true,
        approvalStatus: true,
        dueDate: true,
        assigneeId: true,
        assignees: { select: { userId: true } },
      },
    }),
  ]);

  const summary = {
    total: summaryRows.length,
    assigned: summaryRows.filter(
      (t) => Boolean(t.assigneeId) || t.assignees.length > 0
    ).length,
    active: summaryRows.filter(
      (t) =>
        ACTIVE_STATUSES.includes(t.status) &&
        t.approvalStatus === TaskApprovalStatus.APPROVED
    ).length,
    overdue: summaryRows.filter(
      (t) =>
        t.dueDate.getTime() < todayUtc.getTime() &&
        t.status !== TaskStatus.COMPLETED &&
        t.status !== TaskStatus.CANCELLED &&
        t.approvalStatus === TaskApprovalStatus.APPROVED
    ).length,
    completed: summaryRows.filter((t) => t.status === TaskStatus.COMPLETED)
      .length,
    pendingApproval: summaryRows.filter(
      (t) => t.approvalStatus === TaskApprovalStatus.PENDING_APPROVAL
    ).length,
  };

  return NextResponse.json({ tasks, summary });
}

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  const parsed = createTaskSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid task payload" },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const rawAssigneeIds = Array.from(
    new Set(
      (data.assigneeIds && data.assigneeIds.length > 0
        ? data.assigneeIds
        : data.assigneeId
          ? [data.assigneeId]
          : []
      ).filter(Boolean)
    )
  );
  const normalizedAssigneeIds =
    isContributorOnlyRole(auth.user.systemRole) && rawAssigneeIds.length === 0
      ? [auth.user.id]
      : rawAssigneeIds;

  const startDate = parseDateParam(data.startDate);
  const dueDate = parseDateParam(data.dueDate);
  if (!startDate || !dueDate) {
    return NextResponse.json(
      { error: "Invalid startDate or dueDate (expected YYYY-MM-DD)" },
      { status: 400 }
    );
  }
  if (dueDate.getTime() < startDate.getTime()) {
    return NextResponse.json(
      { error: "Due date must be on or after start date" },
      { status: 400 }
    );
  }

  const [accessibleOrgUnitIds, accessibleUserIds, allActiveUsers] =
    await Promise.all([
      getAccessibleOrgUnitIds(auth.user.id),
      getAccessibleUserIds(auth.user.id),
      prisma.user.findMany({
        where: { isActive: true },
        select: {
          id: true,
          employeeCode: true,
          name: true,
          email: true,
          systemRole: true,
          designation: true,
          managerId: true,
          primaryCentreId: true,
        },
      }),
    ]);

  const actorMeta = allActiveUsers.find((u) => u.id === auth.user.id) ?? null;

  if (!accessibleOrgUnitIds.includes(data.orgUnitId)) {
    return NextResponse.json(
      { error: "Forbidden: target orgUnitId is outside your scope" },
      { status: 403 }
    );
  }

  const userById = new Map(allActiveUsers.map((u) => [u.id, u]));
  const managerByUserId = new Map<string, string | null>(
    allActiveUsers.map((u) => [u.id, u.managerId])
  );
  const accessibleUserSet = new Set(accessibleUserIds);

  if (actorMeta) {
    for (const targetId of normalizedAssigneeIds) {
      const targetUser = userById.get(targetId);
      if (!targetUser) {
        return NextResponse.json(
          { error: "Selected assignee does not exist or is inactive" },
          { status: 400 }
        );
      }
      const check = canAssignTarget({
        actor: actorMeta,
        target: targetUser,
        managerByUserId,
        accessibleUserIds: accessibleUserSet,
      });
      if (!check.allowed) {
        return NextResponse.json(
          { error: `Forbidden: ${check.reason}` },
          { status: 403 }
        );
      }
    }
  }

  const primaryAssigneeId = normalizedAssigneeIds[0] ?? null;
  const isSmartOverride =
    Boolean(data.recommendedUserId) &&
    normalizedAssigneeIds.length > 0 &&
    !normalizedAssigneeIds.includes(data.recommendedUserId!);

  if (isSmartOverride && !data.overrideReason?.trim()) {
    return NextResponse.json(
      {
        error:
          "An overrideReason is required when assigning someone other than the top smart recommendation",
      },
      { status: 400 }
    );
  }

  const fallbackAcademicHeadId =
    allActiveUsers.find((u) => u.systemRole === SystemRole.ACADEMIC_HEAD)?.id ??
    null;

  const selectedAssigneeUsers = normalizedAssigneeIds
    .map((id) => userById.get(id))
    .filter((u): u is NonNullable<typeof u> => Boolean(u));

  const isSameDay = isSameDayDeadline({ startDate, dueDate });
  const effectivePriority = isSameDay ? TaskPriority.CRITICAL : data.priority;
  const autoCritical = isSameDay;

  const coordClassEval = actorMeta
    ? evaluateAcademicCoordinatorSameDayClass({
        creator: actorMeta,
        taskType: data.taskType,
        isSameDay,
        assignees: selectedAssigneeUsers,
        activeUsers: allActiveUsers,
      })
    : { requiresHodApproval: false, hodApprover: null };

  const externalEval = evaluateExternalAssignmentApproval({
    creatorId: auth.user.id,
    creatorName: actorMeta?.name ?? auth.user.name,
    creatorRole: auth.user.systemRole,
    taskTitle: data.title,
    assignees: selectedAssigneeUsers.map((u) => ({
      id: u.id,
      name: u.name,
      managerId: u.managerId,
    })),
    fallbackAcademicHeadId,
  });

  const requiresExternalOrHodApproval =
    coordClassEval.requiresHodApproval || externalEval.requiresManagerApproval;

  const selfOrDirectResolution = requiresExternalOrHodApproval
    ? null
    : await resolveInitialTaskApproval({
        creatorId: auth.user.id,
        creatorRole: auth.user.systemRole,
        creatorManagerId: actorMeta?.managerId ?? null,
        assigneeIds: normalizedAssigneeIds,
        taskType: data.taskType,
      });

  const finalApprovalStatus = requiresExternalOrHodApproval
    ? TaskApprovalStatus.PENDING_APPROVAL
    : selfOrDirectResolution!.approvalStatus;
  const finalApprovedById = requiresExternalOrHodApproval
    ? null
    : selfOrDirectResolution!.approvedById;
  const finalApprovedAt = requiresExternalOrHodApproval
    ? null
    : selfOrDirectResolution!.approvedAt;
  const finalPendingApproverId =
    coordClassEval.requiresHodApproval && coordClassEval.hodApprover
      ? coordClassEval.hodApprover.id
      : externalEval.requiresManagerApproval
        ? externalEval.pendingApproverId
        : selfOrDirectResolution?.isSelfTask &&
            selfOrDirectResolution.approvalStatus ===
              TaskApprovalStatus.PENDING_APPROVAL
          ? (actorMeta?.managerId ?? fallbackAcademicHeadId)
          : null;

  const sameDayEscalationTargets =
    isSameDay && actorMeta
      ? resolveSameDayEscalationTargets({
          creator: actorMeta,
          taskType: data.taskType,
          assignees: selectedAssigneeUsers,
          activeUsers: allActiveUsers,
          hodApprover: coordClassEval.hodApprover,
        })
      : [];

  const needsLevel2Escalation =
    !isSameDay &&
    isCritical24HourAssignment({
      actorRole: auth.user.systemRole,
      priority: effectivePriority,
      startDate,
      dueDate,
      isSelfAssigned: selfOrDirectResolution?.isSelfTask ?? false,
      hasAssignees: normalizedAssigneeIds.length > 0,
    });

  const criticalJustification = data.criticalJustification?.trim() || null;
  if (needsLevel2Escalation && !criticalJustification) {
    return NextResponse.json(
      {
        error:
          "Reason / justification is required when assigning a High or Critical priority task due within 24 hours",
      },
      { status: 400 }
    );
  }

  const created = await prisma.$transaction(async (tx) => {
    // Generate sequential IOI-XXXX code safely
    const existingCodes = await tx.task.findMany({
      where: { code: { startsWith: "IOI-" } },
      select: { code: true },
    });
    let maxNum = 1000;
    for (const row of existingCodes) {
      const n = Number.parseInt(row.code.replace("IOI-", ""), 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
    const nextCode = `IOI-${maxNum + 1}`;

    const task = await tx.task.create({
      data: {
        code: nextCode,
        title: data.title,
        description: data.description || null,
        status: TaskStatus.TODO,
        priority: effectivePriority,
        taskType: data.taskType,
        approvalStatus: finalApprovalStatus,
        requiresManagerApproval: requiresExternalOrHodApproval,
        pendingApproverId: finalPendingApproverId,
        approvedById: finalApprovedById,
        approvedAt: finalApprovedAt,
        criticalJustification:
          criticalJustification ??
          (isSameDay ? "Auto-flagged CRITICAL due to same-day deadline" : null),
        estimatedHours: data.estimatedHours,
        startDate,
        dueDate,
        orgUnitId: data.orgUnitId,
        assigneeId: primaryAssigneeId,
        creatorId: auth.user.id,
        wasRecommended: data.wasRecommended,
        recommendedUserId: data.recommendedUserId || null,
        overrideReason: data.overrideReason || null,
      },
    });

    if (normalizedAssigneeIds.length > 0) {
      const allocatedHours =
        Math.round((data.estimatedHours / normalizedAssigneeIds.length) * 100) /
        100;
      await tx.taskAssignee.createMany({
        data: normalizedAssigneeIds.map((userId) => ({
          taskId: task.id,
          userId,
          allocatedHours,
        })),
      });
    }

    if (data.requiredSkills.length > 0) {
      const dedupSkills = new Map<string, number>();
      for (const rs of data.requiredSkills) {
        dedupSkills.set(rs.skillId, rs.minProficiency);
      }
      await tx.taskSkill.createMany({
        data: Array.from(dedupSkills.entries()).map(
          ([skillId, minProficiency]) => ({
            taskId: task.id,
            skillId,
            minProficiency,
          })
        ),
      });
    }

    await tx.taskAuditLog.create({
      data: {
        taskId: task.id,
        actorId: auth.user.id,
        action: "CREATED",
        toValue: {
          code: nextCode,
          status: TaskStatus.TODO,
          priority: effectivePriority,
          taskType: data.taskType,
          approvalStatus: finalApprovalStatus,
          requiresManagerApproval: requiresExternalOrHodApproval,
          pendingApproverId: finalPendingApproverId,
          estimatedHours: data.estimatedHours,
        },
        note: coordClassEval.requiresHodApproval
          ? `Task ${nextCode} (same-day class) awaiting HOD approval`
          : externalEval.requiresManagerApproval
            ? `Task ${nextCode} assigned by non-manager; awaiting assignee's reporting manager approval`
            : selfOrDirectResolution?.isSelfTask
              ? selfOrDirectResolution.autoApprovedByRule
                ? `Self-task created (${buildAutoApprovalAuditNote(data.taskType)})`
                : `Self-task created and submitted for manager approval`
              : `Task ${nextCode} created`,
      },
    });

    if (selfOrDirectResolution?.autoApprovedByRule) {
      await tx.taskAuditLog.create({
        data: {
          taskId: task.id,
          actorId: auth.user.id,
          action: "TASK_APPROVED",
          toValue: { approvalStatus: TaskApprovalStatus.APPROVED },
          note: buildAutoApprovalAuditNote(data.taskType),
        },
      });
    }

    const extraExternalNotifications = coordClassEval.requiresHodApproval
      ? externalEval.notifications.filter(
          (n) => n.targetUserId !== coordClassEval.hodApprover?.id
        )
      : externalEval.notifications;

    if (externalEval.requiresManagerApproval && extraExternalNotifications.length > 0) {
      await tx.alert.createMany({
        data: extraExternalNotifications.map((n) => ({
          type: AlertType.EXTERNAL_TASK_APPROVAL,
          severity: AlertSeverity.WARNING,
          title: n.title,
          message: n.message,
          targetUserId: n.targetUserId,
          actorId: auth.user.id,
          affectedUserId: n.affectedUserId,
          taskId: task.id,
        })),
      });
    }

    if (isSameDay && actorMeta) {
      await createSameDayEscalationAlerts({
        tx,
        actor: actorMeta,
        taskId: task.id,
        taskCode: nextCode,
        taskTitle: data.title,
        taskType: data.taskType,
        dueDate,
        assignees: selectedAssigneeUsers.map((u) => ({ id: u.id, name: u.name })),
        targets: sameDayEscalationTargets,
        requiresHodApproval: coordClassEval.requiresHodApproval,
        hodApprover: coordClassEval.hodApprover,
        justification: criticalJustification,
        originalPriority: data.priority,
      });
    } else if (needsLevel2Escalation && criticalJustification) {
      await tx.taskAuditLog.create({
        data: {
          taskId: task.id,
          actorId: auth.user.id,
          action: "LEVEL_2_ESCALATION",
          toValue: {
            priority: effectivePriority,
            justification: criticalJustification,
          },
          note: `Level-2 critical 24h escalation triggered. Reason: ${criticalJustification}`,
        },
      });

      await createLevel2EscalationAlerts({
        tx,
        actor: {
          id: auth.user.id,
          name: actorMeta?.name ?? auth.user.name,
          managerId: actorMeta?.managerId ?? null,
        },
        taskId: task.id,
        taskCode: nextCode,
        taskTitle: data.title,
        assigneeIds: normalizedAssigneeIds,
        justification: criticalJustification,
      });
    }

    if (normalizedAssigneeIds.length > 0) {
      const assignees = await tx.user.findMany({
        where: { id: { in: normalizedAssigneeIds } },
        select: { id: true, employeeCode: true, name: true },
      });
      const allocatedHours =
        Math.round((data.estimatedHours / normalizedAssigneeIds.length) * 100) /
        100;
      const namesLabel = assignees.map((a) => a.name).join(", ");
      await tx.taskAuditLog.create({
        data: {
          taskId: task.id,
          actorId: auth.user.id,
          action: isSmartOverride ? "SMART_OVERRIDE" : "ASSIGNED",
          toValue: {
            assigneeIds: normalizedAssigneeIds,
            assigneeNames: assignees.map((a) => a.name),
            allocatedHoursPerAssignee: allocatedHours,
            wasRecommended: data.wasRecommended,
            recommendedUserId: data.recommendedUserId ?? null,
          },
          note: isSmartOverride
            ? `Smart override: ${data.overrideReason}`
            : normalizedAssigneeIds.length > 1
              ? `Assigned to ${assignees.length} members (${namesLabel}) · ${allocatedHours}h each`
              : data.wasRecommended
                ? `Assigned via Smart Suggest to ${namesLabel}`
                : `Assigned to ${namesLabel}`,
        },
      });
    }

    return tx.task.findUniqueOrThrow({
      where: { id: task.id },
      include: {
        orgUnit: { select: { id: true, code: true, name: true, type: true } },
        assignee: {
          select: {
            id: true,
            employeeCode: true,
            name: true,
            systemRole: true,
            designation: true,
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
              },
            },
          },
          orderBy: { assignedAt: "asc" },
        },
        creator: { select: { id: true, employeeCode: true, name: true } },
        approvedBy: { select: { id: true, employeeCode: true, name: true } },
        pendingApprover: {
          select: { id: true, employeeCode: true, name: true },
        },
        requiredSkills: {
          include: { skill: { select: { id: true, name: true, category: true } } },
        },
        _count: { select: { timesheets: true, auditLogs: true } },
      },
    });
  });

  const emailNotifications = await Promise.all(
    selectedAssigneeUsers.map((assignee) =>
      sendTaskAssignmentInvite({
        task: {
          id: created.id,
          code: created.code,
          title: created.title,
          description: created.description,
          taskType: created.taskType,
          priority: created.priority,
          estimatedHours: created.estimatedHours,
          dueDate: created.dueDate,
        },
        creator: {
          id: auth.user.id,
          name: actorMeta?.name ?? auth.user.name,
          role: auth.user.systemRole,
          email: actorMeta?.email ?? auth.user.email ?? null,
        },
        assignee: {
          id: assignee.id,
          name: assignee.name,
          email: assignee.email,
        },
      })
    )
  );
  const emailNotification = summarizeEmailNotifications(emailNotifications);

  return NextResponse.json(
    {
      task: created,
      autoCritical,
      requiresHodApproval: coordClassEval.requiresHodApproval,
      hodApprover: coordClassEval.hodApprover
        ? toNotifiedUserSummary(coordClassEval.hodApprover)
        : null,
      notifiedUsers: sameDayEscalationTargets.map(toNotifiedUserSummary),
      emailNotification,
      emailNotifications,
    },
    { status: 201 }
  );
}
