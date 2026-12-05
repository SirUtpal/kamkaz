import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { createSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const loginSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? "Invalid login credentials",
        },
        { status: 400 }
      );
    }

    const email = parsed.data.email.toLowerCase();
    const user = await prisma.user.findUnique({
      where: { email },
      include: {
        roleDefinition: {
          select: {
            id: true,
            code: true,
            name: true,
            basePermission: true,
            departmentOrTrack: true,
            specialization: true,
          },
        },
        primaryCentre: { select: { id: true, code: true, name: true, type: true } },
        ledOrgUnits: { select: { id: true, code: true, name: true, type: true } },
        memberships: {
          select: {
            id: true,
            orgUnitId: true,
            allocationPercent: true,
            isPrimary: true,
            roleInTeam: true,
          },
        },
      },
    });

    if (!user || !user.isActive) {
      return NextResponse.json(
        { error: "Invalid email or password" },
        { status: 401 }
      );
    }

    const passwordValid = await bcrypt.compare(
      parsed.data.password,
      user.passwordHash
    );
    if (!passwordValid) {
      return NextResponse.json(
        { error: "Invalid email or password" },
        { status: 401 }
      );
    }

    await createSession(user.id, user.systemRole);

    return NextResponse.json({
      user: {
        id: user.id,
        employeeCode: user.employeeCode,
        email: user.email,
        name: user.name,
        systemRole: user.systemRole,
        roleDefinition: user.roleDefinition,
        specialization: user.specialization,
        designation: user.designation,
        dailyCapacityHours: user.dailyCapacityHours,
        primaryCentre: user.primaryCentre,
        ledOrgUnits: user.ledOrgUnits,
        memberships: user.memberships,
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    return NextResponse.json(
      { error: "Authentication service failed" },
      { status: 500 }
    );
  }
}
