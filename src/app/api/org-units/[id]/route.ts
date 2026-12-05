import { NextResponse } from "next/server";
import { OrgUnitType, SystemRole } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

const updateOrgUnitSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2, "Code must be at least 2 characters")
    .max(32)
    .transform((v) => v.toUpperCase())
    .optional(),
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(100)
    .optional(),
  type: z
    .enum([
      OrgUnitType.ORGANIZATION,
      OrgUnitType.CENTRE,
      OrgUnitType.VERTICAL,
      OrgUnitType.SUB_VERTICAL,
      OrgUnitType.DEPARTMENT,
      OrgUnitType.TEAM,
      OrgUnitType.SUB_TEAM,
    ])
    .optional(),
  description: z.string().trim().max(300).nullable().optional(),
  parentId: z.string().min(1).nullable().optional(),
  leadId: z.string().min(1).nullable().optional(),
});

async function wouldCreateCycle(
  unitId: string,
  proposedParentId: string
): Promise<boolean> {
  if (proposedParentId === unitId) return true;

  const allUnits = await prisma.orgUnit.findMany({
    select: { id: true, parentId: true },
  });
  const parentById = new Map(allUnits.map((u) => [u.id, u.parentId]));

  const visited = new Set<string>();
  let cursor: string | null | undefined = proposedParentId;
  while (cursor) {
    if (cursor === unitId) return true;
    if (visited.has(cursor)) break;
    visited.add(cursor);
    cursor = parentById.get(cursor) ?? null;
  }
  return false;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth([SystemRole.ACADEMIC_HEAD]);
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = updateOrgUnitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid OrgUnit update" },
      { status: 400 }
    );
  }

  const existing = await prisma.orgUnit.findUnique({
    where: { id },
  });
  if (!existing) {
    return NextResponse.json({ error: "OrgUnit not found" }, { status: 404 });
  }

  const data = parsed.data;

  if (data.code && data.code !== existing.code) {
    const duplicate = await prisma.orgUnit.findUnique({
      where: { code: data.code },
      select: { id: true },
    });
    if (duplicate) {
      return NextResponse.json(
        { error: `OrgUnit code '${data.code}' already exists` },
        { status: 409 }
      );
    }
  }

  if (data.parentId !== undefined) {
    if (existing.type === OrgUnitType.ORGANIZATION && data.parentId !== null) {
      return NextResponse.json(
        { error: "Root ORGANIZATION unit cannot be re-parented" },
        { status: 400 }
      );
    }
    if (data.parentId !== null) {
      const parentExists = await prisma.orgUnit.findUnique({
        where: { id: data.parentId },
        select: { id: true },
      });
      if (!parentExists) {
        return NextResponse.json(
          { error: "Selected parent OrgUnit not found" },
          { status: 400 }
        );
      }
      if (await wouldCreateCycle(id, data.parentId)) {
        return NextResponse.json(
          {
            error:
              "Cannot move an OrgUnit under itself or one of its own descendants",
          },
          { status: 400 }
        );
      }
    }
  }

  if (data.leadId) {
    const leadUser = await prisma.user.findUnique({
      where: { id: data.leadId, isActive: true },
      select: { id: true },
    });
    if (!leadUser) {
      return NextResponse.json(
        { error: "Selected lead user not found or inactive" },
        { status: 400 }
      );
    }
  }

  const orgUnit = await prisma.orgUnit.update({
    where: { id },
    data: {
      ...(data.code !== undefined ? { code: data.code } : {}),
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.type !== undefined ? { type: data.type } : {}),
      ...(data.description !== undefined
        ? { description: data.description || null }
        : {}),
      ...(data.parentId !== undefined ? { parentId: data.parentId } : {}),
      ...(data.leadId !== undefined ? { leadId: data.leadId || null } : {}),
    },
  });

  return NextResponse.json({ orgUnit });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth([SystemRole.ACADEMIC_HEAD]);
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const existing = await prisma.orgUnit.findUnique({
    where: { id },
    include: {
      _count: {
        select: {
          children: true,
          memberships: true,
          tasks: true,
          centreUsers: true,
          holidays: true,
        },
      },
    },
  });

  if (!existing) {
    return NextResponse.json({ error: "OrgUnit not found" }, { status: 404 });
  }

  if (existing.type === OrgUnitType.ORGANIZATION) {
    return NextResponse.json(
      { error: "Cannot delete the root ORGANIZATION unit" },
      { status: 400 }
    );
  }

  if (existing._count.children > 0) {
    return NextResponse.json(
      {
        error: `Cannot delete '${existing.name}' because it has ${existing._count.children} child unit(s). Re-parent or delete child units first.`,
      },
      { status: 409 }
    );
  }

  if (existing._count.memberships > 0 || existing._count.centreUsers > 0) {
    return NextResponse.json(
      {
        error: `Cannot delete '${existing.name}' because members are still assigned to it. Reassign or remove members first.`,
      },
      { status: 409 }
    );
  }

  if (existing._count.tasks > 0) {
    return NextResponse.json(
      {
        error: `Cannot delete '${existing.name}' because ${existing._count.tasks} task(s) are linked to it.`,
      },
      { status: 409 }
    );
  }

  if (existing._count.holidays > 0) {
    return NextResponse.json(
      {
        error: `Cannot delete '${existing.name}' because ${existing._count.holidays} holiday(s) are attached to it.`,
      },
      { status: 409 }
    );
  }

  await prisma.orgUnit.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
