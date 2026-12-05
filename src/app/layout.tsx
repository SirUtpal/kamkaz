import type { Metadata } from "next";
import { AlertType } from "@prisma/client";
import "./globals.css";
import { AppShell } from "@/components/AppShell";
import { getCurrentUser } from "@/lib/auth";
import { isAcademicHead, isContributorOnlyRole } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { getAccessibleUserIds } from "@/lib/rbac";

export const metadata: Metadata = {
  title: "KamKaz — Workforce Capacity & Smart Allocation",
  description:
    "Enterprise workforce capacity planning, workload tracking, and smart task allocation platform for PW-IOI.",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const user = await getCurrentUser();

  let unreadAlertCount = 0;
  let level2EscalationCount = 0;
  if (user) {
    let scopeWhere: Record<string, unknown> = {};
    if (isContributorOnlyRole(user.systemRole)) {
      scopeWhere = {
        OR: [{ targetUserId: user.id }, { affectedUserId: user.id }],
      };
    } else if (!isAcademicHead(user.systemRole)) {
      const accessibleUserIds = await getAccessibleUserIds(user.id);
      scopeWhere = {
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
    }

    const [unreadTotal, level2Total] = await Promise.all([
      prisma.alert.count({
        where: { isRead: false, isResolved: false, ...scopeWhere },
      }),
      prisma.alert.count({
        where: {
          isRead: false,
          isResolved: false,
          type: AlertType.LEVEL_2_ESCALATION,
          ...scopeWhere,
        },
      }),
    ]);
    unreadAlertCount = unreadTotal;
    level2EscalationCount = level2Total;
  }

  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full bg-[#F7F9FC] text-slate-900 font-sans antialiased">
        {user ? (
          <AppShell
            user={{
              id: user.id,
              name: user.name,
              email: user.email,
              employeeCode: user.employeeCode,
              role: user.systemRole,
              roleDefinitionName: user.roleDefinition?.name ?? null,
              specialization: user.specialization ?? null,
              designation: user.designation,
              primaryCentreName: user.primaryCentre?.name ?? null,
            }}
            unreadAlertCount={unreadAlertCount}
            level2EscalationCount={level2EscalationCount}
          >
            {children}
          </AppShell>
        ) : (
          children
        )}
      </body>
    </html>
  );
}
