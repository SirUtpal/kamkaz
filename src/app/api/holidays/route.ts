import { NextResponse } from "next/server";
import { OrgUnitType, SystemRole } from "@prisma/client";
import { z } from "zod";
import { parseDateParam } from "@/lib/capacity";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

const createHolidaySchema = z.object({
  name: z.string().trim().min(2, "Holiday name is required").max(100),
  date: z.string().min(10, "Date is required"),
  isOptional: z.boolean().optional().default(false),
  orgUnitId: z.string().min(1).optional().nullable(),
});

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const { searchParams } = new URL(request.url);
  const orgUnitFilter = searchParams.get("orgUnitId");

  const where =
    orgUnitFilter === "org-wide"
      ? { orgUnitId: null }
      : orgUnitFilter && orgUnitFilter !== "all"
        ? { orgUnitId: orgUnitFilter }
        : undefined;

  const [holidays, centres] = await Promise.all([
    prisma.holiday.findMany({
      where,
      include: {
        orgUnit: { select: { id: true, code: true, name: true, type: true } },
      },
      orderBy: [{ date: "asc" }, { name: "asc" }],
    }),
    prisma.orgUnit.findMany({
      where: { type: OrgUnitType.CENTRE },
      select: { id: true, code: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);

  return NextResponse.json({ holidays, centres });
}

export async function POST(request: Request) {
  const auth = await requireAuth([SystemRole.ACADEMIC_HEAD]);
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  const parsed = createHolidaySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid holiday payload" },
      { status: 400 }
    );
  }

  const parsedDate = parseDateParam(parsed.data.date);
  if (!parsedDate) {
    return NextResponse.json(
      { error: "Invalid date format (expected YYYY-MM-DD)" },
      { status: 400 }
    );
  }

  const targetOrgUnitId = parsed.data.orgUnitId || null;
  if (targetOrgUnitId) {
    const centre = await prisma.orgUnit.findUnique({
      where: { id: targetOrgUnitId, type: OrgUnitType.CENTRE },
      select: { id: true },
    });
    if (!centre) {
      return NextResponse.json(
        { error: "Holiday orgUnitId must reference a valid Centre" },
        { status: 400 }
      );
    }
  }

  const holiday = await prisma.holiday.create({
    data: {
      name: parsed.data.name,
      date: parsedDate,
      isOptional: parsed.data.isOptional,
      orgUnitId: targetOrgUnitId,
    },
    include: {
      orgUnit: { select: { id: true, code: true, name: true, type: true } },
    },
  });

  return NextResponse.json({ holiday }, { status: 201 });
}
