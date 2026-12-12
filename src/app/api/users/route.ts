import { NextResponse } from "next/server";
import { SystemRole, TaskStatus } from "@prisma/client";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { isAcademicHead } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { getAccessibleUserIds, requireAuth } from "@/lib/rbac";

const membershipInputSchema = z.object({
  orgUnitId: z.string().min(1),
  allocationPercent: z.number().int().min(1).max(100),
  isPrimary: z.boolean().optional().default(false),
  roleInTeam: z.string().trim().min(1).max(80).optional().default("Member"),
});

const nullableEmailSchema = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : v.toLowerCase()))
  .refine(
    (v) => v === null || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v),
    "Please enter a valid email address"
  )
  .nullable()
  .optional()
  .default(null);

const createUserSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(120),
  email: nullableEmailSchema,
  password: z.string().min(6, "Password must be at least 6 characters").optional().default("Password123!"),
  employeeCode: z
    .string()
    .trim()
    .min(2)
    .max(32)
    .transform((v) => v.toUpperCase())
    .optional(),
  systemRole: z.nativeEnum(SystemRole).default(SystemRole.FACULTY),
  roleDefinitionId: z.string().min(1).optional().nullable(),
  specialization: z.string().trim().max(150).optional().nullable(),
  designation: z.string().trim().max(120).optional().nullable(),
  dailyCapacityHours: z.number().min(1).max(16).optional().default(8.0),
  workingDays: z.array(z.number().int().min(1).max(7)).min(1).optional().default([1, 2, 3, 4, 5]),
  primaryCentreId: z.string().min(1).optional().nullable(),
  managerId: z.string().min(1).optional().nullable(),
  memberships: z.array(membershipInputSchema).optional().default([]),
});

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const { searchParams } = new URL(request.url);
  const includeInactive =
    searchParams.get("includeInactive") === "true" &&
    isAcademicHead(auth.user.systemRole);

  const accessibleUserIds = await getAccessibleUserIds(auth.user.id);

  const users = await prisma.user.findMany({
    where: {
      ...(isAcademicHead(auth.user.systemRole)
        ? {}
        : { id: { in: accessibleUserIds } }),
      ...(includeInactive ? {} : { isActive: true }),
    },
    select: {
      id: true,
      employeeCode: true,
      email: true,
      name: true,
      systemRole: true,
      roleDefinitionId: true,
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
      specialization: true,
      designation: true,
      isActive: true,
      dailyCapacityHours: true,
      workingDays: true,
      primaryCentreId: true,
      primaryCentre: { select: { id: true, code: true, name: true } },
      managerId: true,
      manager: {
        select: {
          id: true,
          employeeCode: true,
          name: true,
          systemRole: true,
          designation: true,
        },
      },
      ledOrgUnits: {
        select: { id: true, code: true, name: true, type: true },
      },
      memberships: {
        select: {
          id: true,
          orgUnitId: true,
          allocationPercent: true,
          isPrimary: true,
          roleInTeam: true,
          orgUnit: { select: { id: true, code: true, name: true, type: true } },
        },
        orderBy: [{ isPrimary: "desc" }, { allocationPercent: "desc" }],
      },
      skills: {
        select: {
          id: true,
          skillId: true,
          proficiency: true,
          skill: { select: { id: true, name: true, category: true } },
        },
        orderBy: [{ proficiency: "desc" }, { skill: { name: "asc" } }],
      },
      taskAssignments: {
        where: {
          task: {
            status: {
              in: [
                TaskStatus.TODO,
                TaskStatus.IN_PROGRESS,
                TaskStatus.IN_REVIEW,
                TaskStatus.BLOCKED,
              ],
            },
          },
        },
        select: { taskId: true },
      },
    },
    orderBy: { employeeCode: "asc" },
  });

  const formatted = users.map((u) => ({
    ...u,
    activeTaskCount: u.taskAssignments.length,
    taskAssignments: undefined,
  }));

  return NextResponse.json({ users: formatted });
}

export async function POST(request: Request) {
  const auth = await requireAuth([SystemRole.ACADEMIC_HEAD]);
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  const parsed = createUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid user payload" },
      { status: 400 }
    );
  }

  const data = parsed.data;
  if (data.email) {
    const existingEmail = await prisma.user.findUnique({
      where: { email: data.email },
      select: { id: true },
    });
    if (existingEmail) {
      return NextResponse.json(
        { error: `Email '${data.email}' is already registered` },
        { status: 409 }
      );
    }
  }

  // Validate memberships total <= 100 or unique orgUnits
  const dedupMemberships = new Map<
    string,
    { orgUnitId: string; allocationPercent: number; isPrimary: boolean; roleInTeam: string }
  >();
  for (const m of data.memberships) {
    dedupMemberships.set(m.orgUnitId, m);
  }
  const uniqueMemberships = Array.from(dedupMemberships.values());
  const totalAlloc = uniqueMemberships.reduce(
    (sum, m) => sum + m.allocationPercent,
    0
  );
  if (totalAlloc > 100) {
    return NextResponse.json(
      { error: "Total team allocation percent cannot exceed 100%" },
      { status: 400 }
    );
  }

  if (data.primaryCentreId) {
    const centre = await prisma.orgUnit.findUnique({
      where: { id: data.primaryCentreId },
      select: { id: true },
    });
    if (!centre) {
      return NextResponse.json(
        { error: "Selected primary centre not found" },
        { status: 400 }
      );
    }
  }

  if (data.managerId) {
    const mgr = await prisma.user.findUnique({
      where: { id: data.managerId, isActive: true },
      select: { id: true },
    });
    if (!mgr) {
      return NextResponse.json(
        { error: "Selected reporting manager not found or inactive" },
        { status: 400 }
      );
    }
  }

  const passwordHash = await bcrypt.hash(data.password, 10);

  const created = await prisma.$transaction(async (tx) => {
    let employeeCode = data.employeeCode;
    if (!employeeCode) {
      const existingCodes = await tx.user.findMany({
        where: { employeeCode: { startsWith: "PW-" } },
        select: { employeeCode: true },
      });
      let maxNum = 100;
      for (const row of existingCodes) {
        const n = Number.parseInt(row.employeeCode.replace("PW-", ""), 10);
        if (Number.isFinite(n) && n > maxNum) maxNum = n;
      }
      employeeCode = `PW-${String(maxNum + 1).padStart(3, "0")}`;
    } else {
      const dupCode = await tx.user.findUnique({
        where: { employeeCode },
        select: { id: true },
      });
      if (dupCode) {
        throw new Error(`DUPLICATE_CODE:${employeeCode}`);
      }
    }

    let resolvedSystemRole = data.systemRole;
    if (data.roleDefinitionId) {
      const roleDef = await tx.roleDefinition.findUnique({
        where: { id: data.roleDefinitionId },
        select: { basePermission: true },
      });
      if (roleDef) {
        resolvedSystemRole = roleDef.basePermission;
      }
    }

    const user = await tx.user.create({
      data: {
        employeeCode,
        email: data.email,
        name: data.name,
        passwordHash,
        systemRole: resolvedSystemRole,
        roleDefinitionId: data.roleDefinitionId || null,
        specialization: data.specialization || null,
        designation: data.designation || null,
        dailyCapacityHours: data.dailyCapacityHours,
        workingDays: data.workingDays,
        primaryCentreId: data.primaryCentreId || null,
        managerId: data.managerId || null,
      },
    });

    if (uniqueMemberships.length > 0) {
      const hasPrimary = uniqueMemberships.some((m) => m.isPrimary);
      await tx.teamMembership.createMany({
        data: uniqueMemberships.map((m, idx) => ({
          userId: user.id,
          orgUnitId: m.orgUnitId,
          allocationPercent: m.allocationPercent,
          isPrimary: hasPrimary ? m.isPrimary : idx === 0,
          roleInTeam: m.roleInTeam,
        })),
      });
    }

    return tx.user.findUniqueOrThrow({
      where: { id: user.id },
      select: {
        id: true,
        employeeCode: true,
        email: true,
        name: true,
        systemRole: true,
        roleDefinitionId: true,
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
        specialization: true,
        designation: true,
        isActive: true,
        dailyCapacityHours: true,
        workingDays: true,
        primaryCentreId: true,
        primaryCentre: { select: { id: true, code: true, name: true } },
        managerId: true,
        manager: { select: { id: true, employeeCode: true, name: true } },
        memberships: {
          select: {
            id: true,
            orgUnitId: true,
            allocationPercent: true,
            isPrimary: true,
            roleInTeam: true,
            orgUnit: { select: { id: true, code: true, name: true, type: true } },
          },
        },
      },
    });
  }).catch((err) => {
    if (err instanceof Error && err.message.startsWith("DUPLICATE_CODE:")) {
      return "DUPLICATE_CODE" as const;
    }
    throw err;
  });

  if (created === "DUPLICATE_CODE") {
    return NextResponse.json(
      { error: `Employee code '${data.employeeCode}' already exists` },
      { status: 409 }
    );
  }

  return NextResponse.json({ user: created }, { status: 201 });
}
