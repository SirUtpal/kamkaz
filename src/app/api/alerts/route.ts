import { NextResponse } from "next/server";
import { AlertSeverity, AlertType, Prisma } from "@prisma/client";
import { isAcademicHead, isContributorOnlyRole } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { getAccessibleUserIds, requireAuth } from "@/lib/rbac";

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const { searchParams } = new URL(request.url);
  const isReadParam = searchParams.get("isRead");
  const isResolvedParam = searchParams.get("isResolved");
  const typeParam = searchParams.get("type");
  const severityParam = searchParams.get("severity");

  const accessibleUserIds = isContributorOnlyRole(auth.user.systemRole)
    ? [auth.user.id]
    : await getAccessibleUserIds(auth.user.id);

  const scopeWhere: Prisma.AlertWhereInput = isAcademicHead(
    auth.user.systemRole
  )
    ? {}
    : isContributorOnlyRole(auth.user.systemRole)
      ? {
          OR: [
            { targetUserId: auth.user.id },
            { affectedUserId: auth.user.id },
          ],
        }
      : {
          OR: [
            { targetUserId: auth.user.id },
            { escalatedToUserId: auth.user.id },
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

  const filters: Prisma.AlertWhereInput[] = [scopeWhere];

  if (isReadParam === "true") filters.push({ isRead: true });
  if (isReadParam === "false") filters.push({ isRead: false });

  if (isResolvedParam === "true") filters.push({ isResolved: true });
  if (isResolvedParam === "false") filters.push({ isResolved: false });

  if (
    typeParam &&
    Object.values(AlertType).includes(typeParam as AlertType)
  ) {
    filters.push({ type: typeParam as AlertType });
  }

  if (
    severityParam &&
    Object.values(AlertSeverity).includes(severityParam as AlertSeverity)
  ) {
    filters.push({ severity: severityParam as AlertSeverity });
  }

  const where: Prisma.AlertWhereInput =
    filters.length === 1 ? filters[0] : { AND: filters };

  const [alerts, unreadCount, unresolvedCount, level2EscalationCount] =
    await Promise.all([
      prisma.alert.findMany({
        where,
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
        orderBy: [
          { isResolved: "asc" },
          { isRead: "asc" },
          { createdAt: "desc" },
        ],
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
      prisma.alert.count({
        where: {
          AND: [
            scopeWhere,
            {
              isRead: false,
              isResolved: false,
              type: AlertType.LEVEL_2_ESCALATION,
            },
          ],
        },
      }),
    ]);

  return NextResponse.json({
    alerts,
    unreadCount,
    unresolvedCount,
    level2EscalationCount,
  });
}
