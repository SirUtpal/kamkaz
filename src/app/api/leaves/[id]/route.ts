import { NextResponse } from "next/server";
import { LeaveStatus, SystemRole } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getAccessibleUserIds, requireAuth } from "@/lib/rbac";

const reviewLeaveSchema = z.object({
  action: z.enum(["APPROVE", "REJECT"]),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth([
    SystemRole.ACADEMIC_HEAD,
    SystemRole.DIRECTOR,
    SystemRole.HOD,
  ]);
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = reviewLeaveSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid review action" },
      { status: 400 }
    );
  }

  const existing = await prisma.leave.findUnique({
    where: { id },
    select: { id: true, userId: true, status: true },
  });

  if (!existing) {
    return NextResponse.json({ error: "Leave request not found" }, { status: 404 });
  }

  if (existing.status !== LeaveStatus.PENDING) {
    return NextResponse.json(
      { error: `Leave request is already ${existing.status}` },
      { status: 400 }
    );
  }

  const accessibleUserIds = await getAccessibleUserIds(auth.user.id);
  if (!accessibleUserIds.includes(existing.userId)) {
    return NextResponse.json(
      { error: "Forbidden: leave request is outside your team scope" },
      { status: 403 }
    );
  }

  const nextStatus =
    parsed.data.action === "APPROVE"
      ? LeaveStatus.APPROVED
      : LeaveStatus.REJECTED;

  const leave = await prisma.leave.update({
    where: { id },
    data: {
      status: nextStatus,
      approvedById: auth.user.id,
      approvedAt: new Date(),
    },
    include: {
      user: {
        select: {
          id: true,
          employeeCode: true,
          name: true,
          systemRole: true,
          designation: true,
          primaryCentre: { select: { name: true } },
        },
      },
      approvedBy: {
        select: { id: true, name: true, employeeCode: true },
      },
    },
  });

  return NextResponse.json({ leave });
}
