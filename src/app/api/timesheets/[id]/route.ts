import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAccessibleUserIds, requireAuth } from "@/lib/rbac";
import {
  canEditOrSubmitTimesheet,
  canReviewTimesheet,
  patchTimesheetSchema,
  resolveOwnerUpdate,
  resolveReviewerAction,
} from "@/lib/timesheets";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = patchTimesheetSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid timesheet update" },
      { status: 400 }
    );
  }

  const existing = await prisma.timesheet.findUnique({
    where: { id },
  });

  if (!existing) {
    return NextResponse.json(
      { error: "Timesheet entry not found" },
      { status: 404 }
    );
  }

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

  const { action, hoursLogged, notes, rejectionReason } = parsed.data;

  // Reviewer path (APPROVE / REJECT)
  if (action === "APPROVE" || action === "REJECT") {
    const accessibleUserIds = await getAccessibleUserIds(auth.user.id);
    const permission = canReviewTimesheet({
      actorId: auth.user.id,
      actorRole: auth.user.systemRole,
      ownerId: existing.userId,
      currentStatus: existing.status,
      accessibleUserIds,
    });

    if (!permission.allowed) {
      const isStatusError = existing.status !== "SUBMITTED";
      return NextResponse.json(
        { error: permission.reason ?? "Forbidden" },
        { status: isStatusError ? 400 : 403 }
      );
    }

    const resolution = resolveReviewerAction({
      currentStatus: existing.status,
      action,
      rejectionReason,
    });
    if (!resolution.ok) {
      return NextResponse.json({ error: resolution.error }, { status: 400 });
    }

    const timesheet = await prisma.timesheet.update({
      where: { id },
      data: {
        status: resolution.data.status,
        rejectionReason: resolution.data.rejectionReason,
        reviewedById: auth.user.id,
        reviewedAt: resolution.data.reviewedAt,
      },
      include,
    });

    return NextResponse.json({ timesheet });
  }

  // Owner path (edit hours/notes, SAVE_DRAFT, or SUBMIT)
  if (existing.userId !== auth.user.id) {
    return NextResponse.json(
      { error: "Forbidden: you can only edit or submit your own timesheets" },
      { status: 403 }
    );
  }

  if (
    !canEditOrSubmitTimesheet({
      actorId: auth.user.id,
      ownerId: existing.userId,
      currentStatus: existing.status,
    })
  ) {
    return NextResponse.json(
      {
        error: `Cannot modify a timesheet in ${existing.status} status`,
      },
      { status: 400 }
    );
  }

  const ownerUpdate = resolveOwnerUpdate({
    currentStatus: existing.status,
    action: action === "SUBMIT" ? "SUBMIT" : "SAVE_DRAFT",
    hoursLogged,
    notes,
  });

  if (!ownerUpdate.ok) {
    return NextResponse.json({ error: ownerUpdate.error }, { status: 400 });
  }

  const timesheet = await prisma.timesheet.update({
    where: { id },
    data: ownerUpdate.data,
    include,
  });

  return NextResponse.json({ timesheet });
}
