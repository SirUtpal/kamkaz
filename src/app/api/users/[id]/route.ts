import { NextResponse } from "next/server";
import { SystemRole, TaskStatus } from "@prisma/client";
import { z } from "zod";
import { isAcademicHead, isManagerialRole } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { getAccessibleUserIds, requireAuth } from "@/lib/rbac";
import { canManageMemberEmail } from "@/lib/skills-auth";

const membershipUpdateSchema = z.object({
  orgUnitId: z.string().min(1),
  allocationPercent: z.number().int().min(1).max(100),
  isPrimary: z.boolean().optional().default(false),
  roleInTeam: z.string().trim().min(1).max(80).optional().default("Member"),
});

const nullablePatchEmailSchema = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : v.toLowerCase()))
  .refine(
    (v) => v === null || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v),
    "Please enter a valid email address"
  )
  .nullable()
  .optional();

const patchUserSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  email: nullablePatchEmailSchema,
  systemRole: z.nativeEnum(SystemRole).optional(),
  roleDefinitionId: z.string().min(1).nullable().optional(),
  specialization: z.string().trim().max(150).nullable().optional(),
  designation: z.string().trim().max(120).nullable().optional(),
  dailyCapacityHours: z.number().min(1).max(16).optional(),
  workingDays: z.array(z.number().int().min(1).max(7)).min(1).optional(),
  primaryCentreId: z.string().min(1).nullable().optional(),
  managerId: z.string().min(1).nullable().optional(),
  isActive: z.boolean().optional(),
  memberships: z.array(membershipUpdateSchema).optional(),
});

async function wouldCreateManagerCycle(
  userId: string,
  proposedManagerId: string
): Promise<boolean> {
  if (proposedManagerId === userId) return true;
  const users = await prisma.user.findMany({
    select: { id: true, managerId: true },
  });
  const mgrMap = new Map(users.map((u) => [u.id, u.managerId]));
  const visited = new Set<string>();
  let cursor: string | null | undefined = proposedManagerId;
  while (cursor) {
    if (cursor === userId) return true;
    if (visited.has(cursor)) break;
    visited.add(cursor);
    cursor = mgrMap.get(cursor) ?? null;
  }
  return false;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const isHead = isAcademicHead(auth.user.systemRole);
  const isManager = isManagerialRole(auth.user.systemRole);
  if (!isHead && !isManager) {
    return NextResponse.json(
      { error: "Forbidden: only Academic Head or Managers can update member settings" },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = patchUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid user update" },
      { status: 400 }
    );
  }

  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const data = parsed.data;

  if (!isHead) {
    const hasRestrictedFields =
      data.name !== undefined ||
      data.systemRole !== undefined ||
      data.roleDefinitionId !== undefined ||
      data.specialization !== undefined ||
      data.designation !== undefined ||
      data.dailyCapacityHours !== undefined ||
      data.workingDays !== undefined ||
      data.primaryCentreId !== undefined ||
      data.managerId !== undefined ||
      data.isActive !== undefined ||
      data.memberships !== undefined;
    if (hasRestrictedFields || data.email === undefined) {
      return NextResponse.json(
        { error: "Forbidden: managers can only update work email addresses for scoped members" },
        { status: 403 }
      );
    }

    const accessibleIds = await getAccessibleUserIds(auth.user.id);
    const canEditEmail = canManageMemberEmail(
      { id: auth.user.id, systemRole: auth.user.systemRole },
      {
        id: existing.id,
        systemRole: existing.systemRole,
        managerId: existing.managerId,
      },
      accessibleIds
    );
    if (!canEditEmail) {
      return NextResponse.json(
        { error: "Forbidden: target member is outside your reporting scope" },
        { status: 403 }
      );
    }
  }

  if (data.email && data.email !== existing.email) {
    const dup = await prisma.user.findUnique({
      where: { email: data.email },
      select: { id: true },
    });
    if (dup) {
      return NextResponse.json(
        { error: `Email '${data.email}' is already registered` },
        { status: 409 }
      );
    }
  }

  if (data.managerId !== undefined && data.managerId !== null) {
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
    if (await wouldCreateManagerCycle(id, data.managerId)) {
      return NextResponse.json(
        { error: "Cannot assign circular reporting manager" },
        { status: 400 }
      );
    }
  }

  let uniqueMemberships:
    | Array<{
        orgUnitId: string;
        allocationPercent: number;
        isPrimary: boolean;
        roleInTeam: string;
      }>
    | undefined;

  if (data.memberships !== undefined) {
    const dedup = new Map<
      string,
      {
        orgUnitId: string;
        allocationPercent: number;
        isPrimary: boolean;
        roleInTeam: string;
      }
    >();
    for (const m of data.memberships) {
      dedup.set(m.orgUnitId, m);
    }
    uniqueMemberships = Array.from(dedup.values());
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
  }

  const updated = await prisma.$transaction(async (tx) => {
    let resolvedSystemRole = data.systemRole;
    if (data.roleDefinitionId) {
      const roleDef = await tx.roleDefinition.findUnique({
        where: { id: data.roleDefinitionId },
        select: { basePermission: true },
      });
      if (roleDef && resolvedSystemRole === undefined) {
        resolvedSystemRole = roleDef.basePermission;
      }
    }

    await tx.user.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.email !== undefined ? { email: data.email } : {}),
        ...(resolvedSystemRole !== undefined
          ? { systemRole: resolvedSystemRole }
          : {}),
        ...(data.roleDefinitionId !== undefined
          ? { roleDefinitionId: data.roleDefinitionId || null }
          : {}),
        ...(data.specialization !== undefined
          ? { specialization: data.specialization || null }
          : {}),
        ...(data.designation !== undefined
          ? { designation: data.designation || null }
          : {}),
        ...(data.dailyCapacityHours !== undefined
          ? { dailyCapacityHours: data.dailyCapacityHours }
          : {}),
        ...(data.workingDays !== undefined
          ? { workingDays: data.workingDays }
          : {}),
        ...(data.primaryCentreId !== undefined
          ? { primaryCentreId: data.primaryCentreId || null }
          : {}),
        ...(data.managerId !== undefined
          ? { managerId: data.managerId || null }
          : {}),
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
      },
    });

    if (uniqueMemberships !== undefined) {
      await tx.teamMembership.deleteMany({ where: { userId: id } });
      if (uniqueMemberships.length > 0) {
        const hasPrimary = uniqueMemberships.some((m) => m.isPrimary);
        await tx.teamMembership.createMany({
          data: uniqueMemberships.map((m, idx) => ({
            userId: id,
            orgUnitId: m.orgUnitId,
            allocationPercent: m.allocationPercent,
            isPrimary: hasPrimary ? m.isPrimary : idx === 0,
            roleInTeam: m.roleInTeam,
          })),
        });
      }
    }

    return tx.user.findUniqueOrThrow({
      where: { id },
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
  });

  return NextResponse.json({ user: updated });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth([SystemRole.ACADEMIC_HEAD]);
  if (auth.error) return auth.error;

  const { id } = await context.params;

  if (id === auth.user.id) {
    return NextResponse.json(
      { error: "Cannot remove your own active account" },
      { status: 400 }
    );
  }

  const target = await prisma.user.findUnique({
    where: { id },
    include: {
      _count: {
        select: {
          timesheets: true,
          taskAuditLogs: true,
          createdTasks: true,
          approvedLeaves: true,
          reviewedTimesheets: true,
        },
      },
    },
  });

  if (!target) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const hasHistory =
    target._count.timesheets > 0 ||
    target._count.taskAuditLogs > 0 ||
    target._count.createdTasks > 0 ||
    target._count.approvedLeaves > 0 ||
    target._count.reviewedTimesheets > 0;

  const mode = await prisma.$transaction(async (tx) => {
    // Re-parent direct reports to target's manager so reporting line stays intact
    await tx.user.updateMany({
      where: { managerId: id },
      data: { managerId: target.managerId },
    });

    // Clear unit lead pointers
    await tx.orgUnit.updateMany({
      where: { leadId: id },
      data: { leadId: null },
    });

    // Unassign active tasks (both primary assigneeId and TaskAssignee join rows)
    await tx.taskAssignee.deleteMany({
      where: {
        userId: id,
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
    });
    await tx.task.updateMany({
      where: {
        assigneeId: id,
        status: {
          in: [
            TaskStatus.TODO,
            TaskStatus.IN_PROGRESS,
            TaskStatus.IN_REVIEW,
            TaskStatus.BLOCKED,
          ],
        },
      },
      data: { assigneeId: null },
    });

    // Remove active team memberships
    await tx.teamMembership.deleteMany({ where: { userId: id } });

    if (!hasHistory) {
      await tx.task.updateMany({
        where: { recommendedUserId: id },
        data: { recommendedUserId: null },
      });
      await tx.task.updateMany({
        where: { assigneeId: id },
        data: { assigneeId: null },
      });
      await tx.user.delete({ where: { id } });
      return "deleted" as const;
    }

    await tx.user.update({
      where: { id },
      data: { isActive: false },
    });
    return "offboarded" as const;
  });

  return NextResponse.json({ ok: true, mode });
}
