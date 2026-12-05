import { NextResponse } from "next/server";
import { SystemRole } from "@prisma/client";
import { z } from "zod";
import {
  buildAuthErrorResponse,
  createSession,
  isDemoModeAllowed,
} from "@/lib/auth";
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

export async function GET() {
  if (!isDemoModeAllowed()) {
    return NextResponse.json(
      {
        error:
          "Demo role switching is disabled in production (set NEXT_PUBLIC_DEMO_MODE=true to enable).",
      },
      { status: 403 }
    );
  }

  try {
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
  } catch (error) {
    console.error("Demo switch GET error:", error);
    const formatted = buildAuthErrorResponse(
      error,
      "Failed to load demo accounts"
    );
    return NextResponse.json(formatted.body, { status: formatted.status });
  }
}

export async function POST(request: Request) {
  if (!isDemoModeAllowed()) {
    return NextResponse.json(
      {
        error:
          "Demo role switching is disabled in production (set NEXT_PUBLIC_DEMO_MODE=true to enable).",
      },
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
      const totalUsers = await prisma.user.count();
      if (totalUsers === 0) {
        return NextResponse.json(
          {
            error:
              "Database has 0 seeded users. Run npx prisma migrate deploy and npx prisma db seed against DATABASE_URL.",
            code: "DATABASE_NOT_SEEDED",
          },
          { status: 404 }
        );
      }

      const targetLabel = parsed.data.email
        ? `email ${parsed.data.email.toLowerCase()}`
        : parsed.data.role
          ? `role ${parsed.data.role}`
          : `userId ${parsed.data.userId}`;
      return NextResponse.json(
        {
          error: `No active demo user found for ${targetLabel}.`,
          code: "DEMO_USER_NOT_FOUND",
        },
        { status: 404 }
      );
    }

    await createSession(targetUser.id, targetUser.systemRole);

    return NextResponse.json({ user: targetUser });
  } catch (error) {
    console.error("Demo switch error:", error);
    const formatted = buildAuthErrorResponse(
      error,
      "Failed to switch demo role"
    );
    return NextResponse.json(formatted.body, { status: formatted.status });
  }
}
