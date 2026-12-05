import { redirect } from "next/navigation";
import { AlertType } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { formatIsoDate } from "@/lib/capacity";
import { isAcademicHead, isContributorOnlyRole } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { getAccessibleUserIds } from "@/lib/rbac";
import {
  AlertsWorkspaceClient,
  type SerializedAlert,
} from "@/components/alerts/alerts-workspace";

export const dynamic = "force-dynamic";

export default async function AlertsPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const accessibleUserIds =
    isContributorOnlyRole(user.systemRole)
      ? [user.id]
      : await getAccessibleUserIds(user.id);

  const scopeWhere =
    isAcademicHead(user.systemRole)
      ? {}
      : isContributorOnlyRole(user.systemRole)
        ? {
            OR: [{ targetUserId: user.id }, { affectedUserId: user.id }],
          }
        : {
            OR: [
              { targetUserId: user.id },
              { escalatedToUserId: user.id },
              {
                AND: [
                  {
                    type: {
                      notIn: [
                        AlertType.LEVEL_2_ESCALATION,
                        AlertType.EXTERNAL_TASK_APPROVAL,
                      ],
                    },
                  },
                  { affectedUserId: { in: accessibleUserIds } },
                ],
              },
            ],
          };

  const [alertsRaw, unreadCount, unresolvedCount] = await Promise.all([
    prisma.alert.findMany({
      where: {
        AND: [scopeWhere, { isResolved: false }],
      },
      include: {
        targetUser: {
          select: { id: true, employeeCode: true, name: true, systemRole: true },
        },
        affectedUser: {
          select: { id: true, employeeCode: true, name: true, systemRole: true },
        },
        actor: {
          select: { id: true, employeeCode: true, name: true, systemRole: true },
        },
        escalatedToUser: {
          select: { id: true, employeeCode: true, name: true, systemRole: true },
        },
        task: {
          select: {
            id: true,
            code: true,
            title: true,
            status: true,
            dueDate: true,
          },
        },
      },
      orderBy: [{ isRead: "asc" }, { createdAt: "desc" }],
    }),
    prisma.alert.count({
      where: {
        AND: [scopeWhere, { isRead: false, isResolved: false }],
      },
    }),
    prisma.alert.count({
      where: {
        AND: [scopeWhere, { isResolved: false }],
      },
    }),
  ]);

  const initialAlerts: SerializedAlert[] = alertsRaw.map((a) => ({
    id: a.id,
    type: a.type,
    severity: a.severity,
    title: a.title,
    message: a.message,
    justification: a.justification,
    isRead: a.isRead,
    isResolved: a.isResolved,
    resolvedAt: a.resolvedAt ? a.resolvedAt.toISOString() : null,
    createdAt: a.createdAt.toISOString(),
    targetUser: a.targetUser,
    affectedUser: a.affectedUser,
    actor: a.actor,
    escalatedToUser: a.escalatedToUser,
    task: a.task
      ? {
          id: a.task.id,
          code: a.task.code,
          title: a.task.title,
          status: a.task.status,
          dueDate: formatIsoDate(a.task.dueDate),
        }
      : null,
  }));

  return (
    <AlertsWorkspaceClient
      key={user.id}
      currentUserRole={user.systemRole}
      initialAlerts={initialAlerts}
      initialUnreadCount={unreadCount}
      initialUnresolvedCount={unresolvedCount}
    />
  );
}
