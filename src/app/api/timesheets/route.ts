import { NextResponse } from "next/server";
import { Prisma, TimesheetStatus } from "@prisma/client";
import {
  addUtcDays,
  formatIsoDate,
  getDefaultWeekRange,
  getScopedCapacityOverview,
  parseDateParam,
} from "@/lib/capacity";
import { isAcademicHead, isContributorOnlyRole } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import {
  getAccessibleOrgUnitIds,
  getAccessibleUserIds,
  requireAuth,
} from "@/lib/rbac";
import {
  summarizeTimesheetHours,
  upsertTimesheetSchema,
  validateWorkDate,
} from "@/lib/timesheets";

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const { searchParams } = new URL(request.url);
  const weekStartParam = searchParams.get("weekStart");
  const startParam = searchParams.get("startDate");
  const endParam = searchParams.get("endDate");
  const allDates = searchParams.get("allDates") === "true";
  const statusParam = searchParams.get("status");
  const userIdParam = searchParams.get("userId");
  const taskIdParam = searchParams.get("taskId");

  const defaults = getDefaultWeekRange();
  let rangeStart = defaults.startDate;
  let rangeEnd = defaults.endDate;

  if (weekStartParam) {
    const parsedWeekStart = parseDateParam(weekStartParam);
    if (!parsedWeekStart) {
      return NextResponse.json(
        { error: "Invalid weekStart (expected YYYY-MM-DD)" },
        { status: 400 }
      );
    }
    rangeStart = parsedWeekStart;
    rangeEnd = addUtcDays(parsedWeekStart, 4);
  } else if (startParam || endParam) {
    const parsedStart = startParam
      ? parseDateParam(startParam)
      : defaults.startDate;
    const parsedEnd = endParam ? parseDateParam(endParam) : defaults.endDate;
    if (!parsedStart || !parsedEnd) {
      return NextResponse.json(
        { error: "Invalid startDate or endDate (expected YYYY-MM-DD)" },
        { status: 400 }
      );
    }
    if (parsedEnd.getTime() < parsedStart.getTime()) {
      return NextResponse.json(
        { error: "endDate must be on or after startDate" },
        { status: 400 }
      );
    }
    rangeStart = parsedStart;
    rangeEnd = parsedEnd;
  }

  const accessibleUserIds = isContributorOnlyRole(auth.user.systemRole)
    ? [auth.user.id]
    : await getAccessibleUserIds(auth.user.id);

  if (userIdParam && !accessibleUserIds.includes(userIdParam)) {
    return NextResponse.json(
      { error: "Forbidden: requested userId is outside your scope" },
      { status: 403 }
    );
  }

  const where: Prisma.TimesheetWhereInput = {
    userId: userIdParam ? userIdParam : { in: accessibleUserIds },
    ...(allDates ? {} : { workDate: { gte: rangeStart, lte: rangeEnd } }),
  };

  if (
    statusParam &&
    Object.values(TimesheetStatus).includes(statusParam as TimesheetStatus)
  ) {
    where.status = statusParam as TimesheetStatus;
  }

  if (taskIdParam) {
    where.taskId = taskIdParam;
  }

  const [timesheets, myWeekEntries, capacityOverview] = await Promise.all([
    prisma.timesheet.findMany({
      where,
      include: {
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
      },
      orderBy: [{ workDate: "desc" }, { createdAt: "desc" }],
    }),
    prisma.timesheet.findMany({
      where: {
        userId: auth.user.id,
        workDate: { gte: rangeStart, lte: rangeEnd },
      },
      select: { hoursLogged: true, status: true },
    }),
    getScopedCapacityOverview({
      actorUserId: auth.user.id,
      rangeStart,
      rangeEnd,
    }),
  ]);

  const myCapacity = capacityOverview?.people.find(
    (p) => p.userId === auth.user.id
  );
  const mySummary = summarizeTimesheetHours(myWeekEntries);
  const scopedSummary = summarizeTimesheetHours(timesheets);

  return NextResponse.json({
    range: {
      startDate: formatIsoDate(rangeStart),
      endDate: formatIsoDate(rangeEnd),
    },
    timesheets,
    mySummary: {
      ...mySummary,
      availableHours: myCapacity?.availableHours ?? 0,
      actualUtilizationPct: myCapacity?.actualUtilizationPct ?? 0,
    },
    scopedSummary,
  });
}

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  const parsed = upsertTimesheetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid timesheet payload" },
      { status: 400 }
    );
  }

  const workDate = validateWorkDate(parsed.data.workDate);
  if (!workDate) {
    return NextResponse.json(
      { error: "Invalid workDate (expected YYYY-MM-DD)" },
      { status: 400 }
    );
  }

  const [task, accessibleOrgIds] = await Promise.all([
    prisma.task.findUnique({
      where: { id: parsed.data.taskId },
      select: {
        id: true,
        orgUnitId: true,
        assigneeId: true,
        assignees: { select: { userId: true } },
        creatorId: true,
      },
    }),
    getAccessibleOrgUnitIds(auth.user.id),
  ]);

  if (!task) {
    return NextResponse.json({ error: "Task not found" }, { status: 404 });
  }

  const canLogOnTask =
    isAcademicHead(auth.user.systemRole) ||
    task.assigneeId === auth.user.id ||
    task.assignees.some((a) => a.userId === auth.user.id) ||
    task.creatorId === auth.user.id ||
    accessibleOrgIds.includes(task.orgUnitId);

  if (!canLogOnTask) {
    return NextResponse.json(
      { error: "Forbidden: task is outside your team scope" },
      { status: 403 }
    );
  }

  const existing = await prisma.timesheet.findUnique({
    where: {
      userId_taskId_workDate: {
        userId: auth.user.id,
        taskId: task.id,
        workDate,
      },
    },
  });

  if (
    existing &&
    (existing.status === TimesheetStatus.SUBMITTED ||
      existing.status === TimesheetStatus.APPROVED)
  ) {
    return NextResponse.json(
      {
        error: `Cannot overwrite a timesheet entry that is already ${existing.status}`,
      },
      { status: 400 }
    );
  }

  const nextStatus = parsed.data.status;
  const submittedAt =
    nextStatus === TimesheetStatus.SUBMITTED ? new Date() : null;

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

  const timesheet = existing
    ? await prisma.timesheet.update({
        where: { id: existing.id },
        data: {
          hoursLogged: parsed.data.hoursLogged,
          notes: parsed.data.notes ?? existing.notes,
          status: nextStatus,
          submittedAt,
          reviewedById: null,
          reviewedAt: null,
          rejectionReason: null,
        },
        include,
      })
    : await prisma.timesheet.create({
        data: {
          userId: auth.user.id,
          taskId: task.id,
          workDate,
          hoursLogged: parsed.data.hoursLogged,
          notes: parsed.data.notes ?? null,
          status: nextStatus,
          submittedAt,
        },
        include,
      });

  return NextResponse.json(
    { timesheet },
    { status: existing ? 200 : 201 }
  );
}
