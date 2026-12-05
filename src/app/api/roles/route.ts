import { NextResponse } from "next/server";
import { SystemRole } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

const createRoleSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Role name must be at least 2 characters")
    .max(100),
  code: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .transform((v) => v.toUpperCase().replace(/[^A-Z0-9_-]/g, "-"))
    .optional(),
  basePermission: z.nativeEnum(SystemRole),
  parentRoleId: z.string().min(1).optional().nullable(),
  departmentOrTrack: z.string().trim().max(100).optional().nullable(),
  specialization: z.string().trim().max(150).optional().nullable(),
});

export async function GET() {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const roles = await prisma.roleDefinition.findMany({
    include: {
      parentRole: {
        select: { id: true, code: true, name: true, basePermission: true },
      },
      _count: {
        select: { users: true, childRoles: true },
      },
    },
    orderBy: [{ isSystem: "desc" }, { createdAt: "asc" }],
  });

  return NextResponse.json({ roles });
}

export async function POST(request: Request) {
  const auth = await requireAuth([SystemRole.ACADEMIC_HEAD]);
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  const parsed = createRoleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid role payload" },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const generatedCode =
    data.code ||
    `ROLE-${data.name
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 28)}`;

  const [dupName, dupCode] = await Promise.all([
    prisma.roleDefinition.findUnique({
      where: { name: data.name },
      select: { id: true },
    }),
    prisma.roleDefinition.findUnique({
      where: { code: generatedCode },
      select: { id: true },
    }),
  ]);

  if (dupName) {
    return NextResponse.json(
      { error: `Role '${data.name}' already exists` },
      { status: 409 }
    );
  }
  if (dupCode) {
    return NextResponse.json(
      { error: `Role code '${generatedCode}' already exists` },
      { status: 409 }
    );
  }

  if (data.parentRoleId) {
    const parent = await prisma.roleDefinition.findUnique({
      where: { id: data.parentRoleId },
      select: { id: true },
    });
    if (!parent) {
      return NextResponse.json(
        { error: "Selected parent role was not found" },
        { status: 400 }
      );
    }
  }

  const role = await prisma.roleDefinition.create({
    data: {
      name: data.name,
      code: generatedCode,
      basePermission: data.basePermission,
      parentRoleId: data.parentRoleId || null,
      departmentOrTrack: data.departmentOrTrack || null,
      specialization: data.specialization || null,
      isSystem: false,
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

  return NextResponse.json({ role }, { status: 201 });
}
