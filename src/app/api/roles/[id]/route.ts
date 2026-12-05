import { NextResponse } from "next/server";
import { SystemRole } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

const patchRoleSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  basePermission: z.nativeEnum(SystemRole).optional(),
  parentRoleId: z.string().min(1).nullable().optional(),
  departmentOrTrack: z.string().trim().max(100).nullable().optional(),
  specialization: z.string().trim().max(150).nullable().optional(),
});

async function wouldCreateRoleCycle(
  roleId: string,
  proposedParentId: string
): Promise<boolean> {
  if (proposedParentId === roleId) return true;
  const roles = await prisma.roleDefinition.findMany({
    select: { id: true, parentRoleId: true },
  });
  const parentMap = new Map(roles.map((r) => [r.id, r.parentRoleId]));
  const visited = new Set<string>();
  let cursor: string | null | undefined = proposedParentId;
  while (cursor) {
    if (cursor === roleId) return true;
    if (visited.has(cursor)) break;
    visited.add(cursor);
    cursor = parentMap.get(cursor) ?? null;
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
  const parsed = patchRoleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid role update" },
      { status: 400 }
    );
  }

  const existing = await prisma.roleDefinition.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Role not found" }, { status: 404 });
  }

  const data = parsed.data;
  if (data.parentRoleId) {
    if (await wouldCreateRoleCycle(id, data.parentRoleId)) {
      return NextResponse.json(
        { error: "Cannot set a descendant role as parent role" },
        { status: 400 }
      );
    }
  }

  const role = await prisma.roleDefinition.update({
    where: { id },
    data: {
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.basePermission !== undefined
        ? { basePermission: data.basePermission }
        : {}),
      ...(data.parentRoleId !== undefined
        ? { parentRoleId: data.parentRoleId || null }
        : {}),
      ...(data.departmentOrTrack !== undefined
        ? { departmentOrTrack: data.departmentOrTrack || null }
        : {}),
      ...(data.specialization !== undefined
        ? { specialization: data.specialization || null }
        : {}),
    },
    include: {
      parentRole: {
        select: { id: true, code: true, name: true, basePermission: true },
      },
      _count: {
        select: { users: true, childRoles: true },
      },
    },
  });

  return NextResponse.json({ role });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth([SystemRole.ACADEMIC_HEAD]);
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const existing = await prisma.roleDefinition.findUnique({
    where: { id },
    include: { _count: { select: { users: true, childRoles: true } } },
  });

  if (!existing) {
    return NextResponse.json({ error: "Role not found" }, { status: 404 });
  }
  if (existing.isSystem) {
    return NextResponse.json(
      { error: "Built-in system roles cannot be deleted" },
      { status: 400 }
    );
  }
  if (existing._count.users > 0) {
    return NextResponse.json(
      {
        error: `Cannot delete role while ${existing._count.users} member(s) are assigned to it`,
      },
      { status: 400 }
    );
  }
  if (existing._count.childRoles > 0) {
    return NextResponse.json(
      { error: "Re-parent child roles before deleting this role" },
      { status: 400 }
    );
  }

  await prisma.roleDefinition.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
