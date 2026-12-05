import { NextResponse } from "next/server";
import { SystemRole } from "@prisma/client";
import { z } from "zod";
import { createSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const demoSwitchSchema = z
  .object({
    role: z.nativeEnum(SystemRole).optional(),
    email: z.string().trim().email().optional(),
    userId: z.string().min(1).optional(),
  })
  .refine((data) => Boolean(data.role || data.email || data.userId), {
    message: "One of email, userId, or role is required",
  });

function isDemoSwitchAllowed(): boolean {
  if (process.env.NEXT_PUBLIC_DEMO_MODE === "false") return false;
  if (process.env.NEXT_PUBLIC_DEMO_MODE === "true") return true;
  return process.env.NODE_ENV !== "production";
}

export async function GET() {
  if (!isDemoSwitchAllowed()) {
    return NextResponse.json(
      { error: "Demo role switching is disabled in production" },
      { status: 403 }
    );
  }

  const users = await prisma.user.findMany({
    where: { isActive: true },
    select: {
      id: true,
      employeeCode: true,
      email: true,
      name: true,
      systemRole: true,
      roleDefinition: {
        select: { id: true, code: true, name: true, departmentOrTrack: true },
      },
      specialization: true,
      designation: true,
      primaryCentreId: true,
      primaryCentre: {
        select: { id: true, code: true, name: true },
      },
    },
    orderBy: [{ employeeCode: "asc" }],
  });

  return NextResponse.json({ users });
}

export async function POST(request: Request) {
  if (!isDemoSwitchAllowed()) {
    return NextResponse.json(
      { error: "Demo role switching is disabled in production" },
      { status: 403 }
    );
  }

  try {
    const body = await request.json().catch(() => null);
    const parsed = demoSwitchSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ?? "Invalid demo switch payload",
        },
        { status: 400 }
      );
    }

    const userSelect = {
      id: true,
      employeeCode: true,
      email: true,
      name: true,
      systemRole: true,
      roleDefinition: {
        select: { id: true, code: true, name: true, departmentOrTrack: true },
      },
      specialization: true,
      designation: true,
      primaryCentre: {
        select: { id: true, code: true, name: true, type: true },
      },
    };

    const targetUser = parsed.data.userId
      ? await prisma.user.findFirst({
          where: { id: parsed.data.userId, isActive: true },
          select: userSelect,
        })
      : parsed.data.email
        ? await prisma.user.findFirst({
            where: { email: parsed.data.email.toLowerCase(), isActive: true },
            select: userSelect,
          })
        : await prisma.user.findFirst({
            where: { systemRole: parsed.data.role, isActive: true },
            orderBy: { employeeCode: "asc" },
            select: userSelect,
          });

    if (!targetUser) {
      return NextResponse.json(
        { error: "No active demo user found for that account" },
        { status: 404 }
      );
    }

    await createSession(targetUser.id, targetUser.systemRole);

    return NextResponse.json({ user: targetUser });
  } catch (error) {
    console.error("Demo switch error:", error);
    return NextResponse.json(
      { error: "Failed to switch demo role" },
      { status: 500 }
    );
  }
}
