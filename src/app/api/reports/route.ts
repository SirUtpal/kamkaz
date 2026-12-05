import { NextResponse } from "next/server";
import { SystemRole } from "@prisma/client";
import { getDefaultWeekRange, parseDateParam } from "@/lib/capacity";
import { hasPermission, requireAuth } from "@/lib/rbac";
import { generateScopedReportDatasets } from "@/lib/reports";

export async function GET(request: Request) {
  const auth = await requireAuth([
    SystemRole.ACADEMIC_HEAD,
    SystemRole.DIRECTOR,
  ]);
  if (auth.error) return auth.error;

  if (!hasPermission(auth.user.systemRole, "reports:view")) {
    return NextResponse.json(
      { error: "Forbidden: reports require Director or Academic Head role" },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(request.url);
  const startParam = searchParams.get("startDate");
  const endParam = searchParams.get("endDate");
  const orgUnitIdParam = searchParams.get("orgUnitId") || undefined;

  const defaults = getDefaultWeekRange();
  const rangeStart = startParam ? parseDateParam(startParam) : defaults.startDate;
  const rangeEnd = endParam ? parseDateParam(endParam) : defaults.endDate;

  if (!rangeStart || !rangeEnd || rangeEnd.getTime() < rangeStart.getTime()) {
    return NextResponse.json(
      { error: "Invalid startDate or endDate (expected YYYY-MM-DD)" },
      { status: 400 }
    );
  }

  const data = await generateScopedReportDatasets({
    actorUserId: auth.user.id,
    actorRole: auth.user.systemRole,
    rangeStart,
    rangeEnd,
    orgUnitId: orgUnitIdParam,
  });

  if (!data) {
    return NextResponse.json(
      { error: "Forbidden: requested orgUnitId is outside your scope" },
      { status: 403 }
    );
  }

  return NextResponse.json(data);
}
