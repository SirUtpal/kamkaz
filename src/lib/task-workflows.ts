import {
  AlertSeverity,
  AlertType,
  Prisma,
  SystemRole,
  TaskApprovalStatus,
  TaskType,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  formatSameDayCriticalMessage,
  toCalendarIsoDate,
  type EscalationUserNode,
} from "@/lib/task-escalation";
import {
  formatLevel2EscalationMessage,
  resolveUpwardEscalationRecipientIds,
  TASK_TYPE_META,
} from "@/lib/task-meta";

/**
 * Determines approval status for a newly created task.
 * - Downward assignments (or Academic Head tasks): APPROVED immediately.
 * - Self-created tasks (assigneeIds === [creatorId]): checks direct manager's
 *   AutoApprovalRule for `taskType`; defaults to PENDING_APPROVAL if none enabled.
 */
export async function resolveInitialTaskApproval(params: {
  creatorId: string;
  creatorRole: SystemRole;
  creatorManagerId: string | null;
  assigneeIds: string[];
  taskType: TaskType;
}): Promise<{
  isSelfTask: boolean;
  approvalStatus: TaskApprovalStatus;
  approvedById: string | null;
  approvedAt: Date | null;
  autoApprovedByRule: boolean;
}> {
  const isSelfTask =
    params.assigneeIds.length === 1 &&
    params.assigneeIds[0] === params.creatorId;

  if (!isSelfTask || params.creatorRole === SystemRole.ACADEMIC_HEAD) {
    return {
      isSelfTask,
      approvalStatus: TaskApprovalStatus.APPROVED,
      approvedById: params.creatorId,
      approvedAt: new Date(),
      autoApprovedByRule: false,
    };
  }

  if (params.creatorManagerId) {
    const rule = await prisma.autoApprovalRule.findUnique({
      where: {
        managerId_taskType: {
          managerId: params.creatorManagerId,
          taskType: params.taskType,
        },
      },
      select: { autoApprove: true },
    });

    if (rule?.autoApprove) {
      return {
        isSelfTask: true,
        approvalStatus: TaskApprovalStatus.APPROVED,
        approvedById: params.creatorManagerId,
        approvedAt: new Date(),
        autoApprovedByRule: true,
      };
    }
  }

  return {
    isSelfTask: true,
    approvalStatus: TaskApprovalStatus.PENDING_APPROVAL,
    approvedById: null,
    approvedAt: null,
    autoApprovedByRule: false,
  };
}

export function buildAutoApprovalAuditNote(taskType: TaskType): string {
  const label = TASK_TYPE_META[taskType]?.label ?? taskType;
  return `Auto-approved via manager rule for ${label}`;
}

export async function createLevel2EscalationAlerts(params: {
  tx: Prisma.TransactionClient;
  actor: { id: string; name: string; managerId: string | null };
  taskId: string;
  taskCode: string;
  taskTitle: string;
  assigneeIds: string[];
  justification: string;
}) {
  const { tx, actor, taskId, taskCode, taskTitle, assigneeIds, justification } =
    params;

  const [academicHeadUsers, juniorUsers] = await Promise.all([
    tx.user.findMany({
      where: { systemRole: SystemRole.ACADEMIC_HEAD, isActive: true },
      select: { id: true },
    }),
    assigneeIds.length > 0
      ? tx.user.findMany({
          where: { id: { in: assigneeIds } },
          select: { id: true, name: true },
        })
      : Promise.resolve([]),
  ]);

  const recipientIds = resolveUpwardEscalationRecipientIds({
    actorUserId: actor.id,
    actorManagerId: actor.managerId,
    academicHeadUserIds: academicHeadUsers.map((u) => u.id),
  });

  if (recipientIds.length === 0) return;

  const message = formatLevel2EscalationMessage({
    managerName: actor.name,
    taskTitle,
    juniorNames: juniorUsers.map((u) => u.name),
    justification,
  });

  await tx.alert.createMany({
    data: recipientIds.map((recipientId) => ({
      type: AlertType.LEVEL_2_ESCALATION,
      severity: AlertSeverity.CRITICAL,
      title: `Level-2 Escalation: ${taskCode} (24h Critical)`,
      message,
      justification,
      isRead: false,
      isResolved: false,
      targetUserId: recipientId,
      escalatedToUserId: recipientId,
      actorId: actor.id,
      affectedUserId: assigneeIds[0] ?? null,
      taskId,
    })),
  });
}

export async function createSameDayEscalationAlerts(params: {
  tx: Prisma.TransactionClient;
  actor: EscalationUserNode;
  taskId: string;
  taskCode: string;
  taskTitle: string;
  taskType: TaskType;
  dueDate: Date;
  assignees: Array<{ id: string; name: string }>;
  targets: EscalationUserNode[];
  requiresHodApproval: boolean;
  hodApprover: EscalationUserNode | null;
  justification?: string | null;
  originalPriority?: string;
}) {
  const {
    tx,
    actor,
    taskId,
    taskCode,
    taskTitle,
    taskType,
    dueDate,
    assignees,
    targets,
    requiresHodApproval,
    hodApprover,
    justification,
    originalPriority,
  } = params;

  const dueIso = toCalendarIsoDate(dueDate) ?? dueDate.toISOString().slice(0, 10);
  const assigneeNames = assignees.map((a) => a.name);
  const noteReason =
    justification?.trim() || "Same-day deadline auto-flagged as CRITICAL";

  await tx.taskAuditLog.create({
    data: {
      taskId,
      actorId: actor.id,
      action: "LEVEL_2_ESCALATION",
      toValue: {
        priority: "CRITICAL",
        originalPriority: originalPriority ?? "CRITICAL",
        autoCritical: true,
        requiresHodApproval,
        hodApproverId: hodApprover?.id ?? null,
        notifiedUserIds: targets.map((t) => t.id),
        dueDate: dueIso,
      },
      note: requiresHodApproval
        ? `Same-day critical class auto-flagged CRITICAL; awaiting HOD approval (${hodApprover?.name ?? "HOD"}) and notified ${targets.map((t) => t.name).join(", ") || "leadership"}.`
        : `Same-day critical task auto-flagged CRITICAL (${noteReason}); notified ${targets.map((t) => t.name).join(", ") || "leadership"}.`,
    },
  });

  if (targets.length > 0) {
    const existingEscalations = await tx.alert.findMany({
      where: {
        taskId,
        type: AlertType.LEVEL_2_ESCALATION,
        isResolved: false,
      },
      select: { targetUserId: true },
    });
    const existingTargetSet = new Set(
      existingEscalations.map((a) => a.targetUserId)
    );
    const freshTargets = targets.filter((t) => !existingTargetSet.has(t.id));

    if (freshTargets.length > 0) {
      const message = formatSameDayCriticalMessage({
        creatorName: actor.name,
        taskTitle,
        taskType,
        assigneeNames,
        dueIso,
        requiresHodApproval,
        hodName: hodApprover?.name ?? null,
      });

      await tx.alert.createMany({
        data: freshTargets.map((recipient) => ({
          type: AlertType.LEVEL_2_ESCALATION,
          severity: AlertSeverity.CRITICAL,
          title: `Same-Day Critical Task: ${taskCode} (CRITICAL)`,
          message,
          justification: noteReason,
          isRead: false,
          isResolved: false,
          targetUserId: recipient.id,
          escalatedToUserId: recipient.id,
          actorId: actor.id,
          affectedUserId: assignees[0]?.id ?? actor.id,
          taskId,
        })),
      });
    }
  }

  if (requiresHodApproval && hodApprover) {
    const existingApproval = await tx.alert.findFirst({
      where: {
        taskId,
        type: AlertType.EXTERNAL_TASK_APPROVAL,
        targetUserId: hodApprover.id,
        isResolved: false,
      },
      select: { id: true },
    });

    if (!existingApproval) {
      const targetNames =
        assigneeNames.length > 0 ? assigneeNames.join(", ") : "assigned faculty";
      await tx.alert.create({
        data: {
          type: AlertType.EXTERNAL_TASK_APPROVAL,
          severity: AlertSeverity.CRITICAL,
          title: `HOD Approval Required: "${taskTitle}" (Same-Day Critical Class)`,
          message: `${actor.name} scheduled a same-day critical class "${taskTitle}" for ${targetNames} (due ${dueIso}). HOD approval is required before activation.`,
          targetUserId: hodApprover.id,
          actorId: actor.id,
          affectedUserId: assignees[0]?.id ?? actor.id,
          taskId,
        },
      });
    }
  }
}
