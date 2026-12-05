import { redirect } from "next/navigation";
import { TaskStatus, TimesheetStatus } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import {
  formatIsoDate,
  getDefaultWeekRange,
  getScopedCapacityOverview,
} from "@/lib/capacity";
import { isContributorOnlyRole, isManagerialRole } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { getAccessibleOrgUnitIds, getAccessibleUserIds } from "@/lib/rbac";
import { summarizeTimesheetHours } from "@/lib/timesheets";
import {
  TimesheetsWorkspaceClient,
  type LoggableTaskOption,
  type SerializedTimesheet,
} from "@/components/timesheets/timesheets-workspace";

export const dynamic = "force-dynamic";

export default async function TimesheetsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const sp = await searchParams;
  const { startDate, endDate } = getDefaultWeekRange();

  const [accessibleOrgIds, accessibleUserIds] = await Promise.all([
    getAccessibleOrgUnitIds(user.id),
    getAccessibleUserIds(user.id),
  ]);

  const canReview = isManagerialRole(user.systemRole);

  const scopeUserIds =
    isContributorOnlyRole(user.systemRole) ? [user.id] : accessibleUserIds;

  const include = {
    user: {
      select: {
        id: true,
        employeeCode: true,
        name: true,
        systemRole: true,
        primaryCentre: { select: { name: true } },
      },
    },
    task: {
      select: {
        id: true,
        code: true,
        title: true,
        status: true,
        orgUnit: { select: { id: true, name: true, code: true } },
      },
    },
    reviewedBy: {
      select: { id: true, employeeCode: true, name: true },
    },
  };

  const [weekEntriesRaw, pendingApprovalsRaw, tasksRaw, capacityOverview] =
    await Promise.all([
      prisma.timesheet.findMany({
        where: {
          userId: { in: scopeUserIds },
          workDate: { gte: startDate, lte: endDate },
        },
        include,
        orderBy: [{ workDate: "desc" }, { createdAt: "desc" }],
      }),
      canReview
        ? prisma.timesheet.findMany({
            where: {
              userId: { in: scopeUserIds },
              status: TimesheetStatus.SUBMITTED,
            },
            include,
            orderBy: [{ workDate: "desc" }, { createdAt: "desc" }],
          })
        : Promise.resolve([]),
      prisma.task.findMany({
        where: {
          status: {
            in: [
              TaskStatus.TODO,
              TaskStatus.IN_PROGRESS,
              TaskStatus.IN_REVIEW,
              TaskStatus.BLOCKED,
            ],
          },
          OR: [
            { assigneeId: user.id },
            { assignees: { some: { userId: user.id } } },
            { creatorId: user.id },
            ...(accessibleOrgIds.length > 0
              ? [{ orgUnitId: { in: accessibleOrgIds } }]
              : []),
          ],
        },
        select: {
          id: true,
          code: true,
          title: true,
          orgUnit: { select: { name: true } },
        },
        orderBy: { code: "asc" },
      }),
      getScopedCapacityOverview({
        actorUserId: user.id,
        rangeStart: startDate,
        rangeEnd: endDate,
      }),
    ]);

  const serialize = (t: (typeof weekEntriesRaw)[number]): SerializedTimesheet => ({
    id: t.id,
    userId: t.userId,
    taskId: t.taskId,
    workDate: formatIsoDate(t.workDate),
    hoursLogged: t.hoursLogged,
    notes: t.notes,
    status: t.status,
    submittedAt: t.submittedAt ? t.submittedAt.toISOString() : null,
    reviewedAt: t.reviewedAt ? t.reviewedAt.toISOString() : null,
    rejectionReason: t.rejectionReason,
    user: t.user,
    task: t.task,
    reviewedBy: t.reviewedBy,
  });

  const initialWeekEntries = weekEntriesRaw.map(serialize);
  const initialPendingApprovals = pendingApprovalsRaw.map(serialize);
  const myWeekEntries = initialWeekEntries.filter((e) => e.userId === user.id);
  const mySummaryHours = summarizeTimesheetHours(myWeekEntries);
  const myCapacity = capacityOverview?.people.find(
    (p) => p.userId === user.id
  );

  const loggableTasks: LoggableTaskOption[] = tasksRaw.map((t) => ({
    id: t.id,
    code: t.code,
    title: t.title,
    orgUnitName: t.orgUnit.name,
  }));

  const rangeIso = {
    startDate: formatIsoDate(startDate),
    endDate: formatIsoDate(endDate),
  };

  return (
    <TimesheetsWorkspaceClient
      key={user.id}
      currentUserId={user.id}
      currentUserRole={user.systemRole}
      initialTab={sp.tab}
      defaultRange={rangeIso}
      initialRange={rangeIso}
      initialWeekEntries={initialWeekEntries}
      initialPendingApprovals={initialPendingApprovals}
      initialMySummary={{
        ...mySummaryHours,
        availableHours: myCapacity?.availableHours ?? 0,
        actualUtilizationPct: myCapacity?.actualUtilizationPct ?? 0,
      }}
      loggableTasks={loggableTasks}
    />
  );
}
