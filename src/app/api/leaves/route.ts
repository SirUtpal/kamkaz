import { NextResponse } from "next/server";
import { LeaveStatus, LeaveType } from "@prisma/client";
import { z } from "zod";
import { parseDateParam } from "@/lib/capacity";
import { prisma } from "@/lib/prisma";
import { getAccessibleUserIds, requireAuth } from "@/lib/rbac";

const createLeaveSchema = z.object({
  type: z.nativeEnum(LeaveType),
  startDate: z.string().min(10, "Start date is required"),
  endDate: z.string().min(10, "End date is required"),
  hoursPerDay: z.union([z.literal(4), z.literal(8)]),
  reason: z.string().trim().max(300).optional(),
});

export async function GET() {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const accessibleUserIds = await getAccessibleUserIds(auth.user.id);

  const leaves = await prisma.leave.findMany({
    where: { userId: { in: accessibleUserIds } },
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
    orderBy: [{ status: "asc" }, { startDate: "desc" }, { createdAt: "desc" }],
  });

  return NextResponse.json({ leaves });
}

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  const parsed = createLeaveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid leave request" },
      { status: 400 }
    );
  }

  const startDate = parseDateParam(parsed.data.startDate);
  const endDate = parseDateParam(parsed.data.endDate);

  if (!startDate || !endDate) {
    return NextResponse.json(
      { error: "Invalid startDate or endDate (expected YYYY-MM-DD)" },
      { status: 400 }
    );
  }

  if (endDate.getTime() < startDate.getTime()) {
    return NextResponse.json(
      { error: "End date must be on or after start date" },
      { status: 400 }
    );
  }

  const leave = await prisma.leave.create({
    data: {
      userId: auth.user.id,
      type: parsed.data.type,
      startDate,
      endDate,
      hoursPerDay: parsed.data.hoursPerDay,
      reason: parsed.data.reason || null,
      status: LeaveStatus.PENDING,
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

  return NextResponse.json({ leave }, { status: 201 });
}
