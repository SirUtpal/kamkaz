import { NextResponse } from "next/server";
import { OrgUnitType, SystemRole } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import {
  getDefaultWeekRange,
  getScopedCapacityOverview,
  parseDateParam,
} from "@/lib/capacity";

const createOrgUnitSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2, "Code must be at least 2 characters")
    .max(32)
    .transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(100),
  type: z.enum([
    OrgUnitType.CENTRE,
    OrgUnitType.VERTICAL,
    OrgUnitType.SUB_VERTICAL,
    OrgUnitType.DEPARTMENT,
    OrgUnitType.TEAM,
    OrgUnitType.SUB_TEAM,
  ]),
  description: z.string().trim().max(300).optional().nullable(),
  parentId: z.string().min(1, "Parent OrgUnit is required"),
  leadId: z.string().min(1).optional().nullable(),
});

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const { searchParams } = new URL(request.url);
  const startParam = searchParams.get("startDate");
  const endParam = searchParams.get("endDate");

  const defaults = getDefaultWeekRange();
  const rangeStart = startParam ? parseDateParam(startParam) : defaults.startDate;
  const rangeEnd = endParam ? parseDateParam(endParam) : defaults.endDate;

  if (!rangeStart || !rangeEnd || rangeEnd.getTime() < rangeStart.getTime()) {
    return NextResponse.json(
      { error: "Invalid date range (expected YYYY-MM-DD with endDate >= startDate)" },
      { status: 400 }
    );
  }

  const overview = await getScopedCapacityOverview({
    actorUserId: auth.user.id,
    rangeStart,
    rangeEnd,
  });

  if (!overview) {
    return NextResponse.json({ error: "Unable to compute org tree" }, { status: 500 });
  }

  const potentialLeads =
    auth.user.systemRole === SystemRole.ACADEMIC_HEAD
      ? await prisma.user.findMany({
          where: { isActive: true },
          select: { id: true, name: true, employeeCode: true, systemRole: true },
          orderBy: { name: "asc" },
        })
      : [];

  return NextResponse.json({
    range: overview.range,
    summary: overview.summary,
    tree: overview.roots,
    membersByUnitId: Object.fromEntries(overview.membersByUnitId.entries()),
    potentialLeads,
  });
}

export async function POST(request: Request) {
  const auth = await requireAuth([SystemRole.ACADEMIC_HEAD]);
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  const parsed = createOrgUnitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid OrgUnit payload" },
      { status: 400 }
    );
  }

  const { code, name, type, description, parentId, leadId } = parsed.data;

  const [existingCode, parentUnit, leadUser] = await Promise.all([
    prisma.orgUnit.findUnique({ where: { code }, select: { id: true } }),
    prisma.orgUnit.findUnique({ where: { id: parentId }, select: { id: true } }),
    leadId
      ? prisma.user.findUnique({ where: { id: leadId, isActive: true }, select: { id: true } })
      : Promise.resolve(null),
  ]);

  if (existingCode) {
    return NextResponse.json(
      { error: `OrgUnit code '${code}' already exists` },
      { status: 409 }
    );
  }

  if (!parentUnit) {
    return NextResponse.json(
      { error: "Parent OrgUnit not found" },
      { status: 400 }
    );
  }

  if (leadId && !leadUser) {
    return NextResponse.json(
      { error: "Selected Lead user not found or inactive" },
      { status: 400 }
    );
  }

  const orgUnit = await prisma.orgUnit.create({
    data: {
      code,
      name,
      type,
      description: description || null,
      parentId,
      leadId: leadId || null,
    },
  });

  return NextResponse.json({ orgUnit }, { status: 201 });
}
