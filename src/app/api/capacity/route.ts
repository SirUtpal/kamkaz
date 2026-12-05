import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import {
  getDefaultWeekRange,
  getScopedCapacityOverview,
  parseDateParam,
} from "@/lib/capacity";

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const { searchParams } = new URL(request.url);
  const startParam = searchParams.get("startDate");
  const endParam = searchParams.get("endDate");
  const orgUnitId = searchParams.get("orgUnitId") ?? undefined;

  const defaults = getDefaultWeekRange();
  const rangeStart = startParam ? parseDateParam(startParam) : defaults.startDate;
  const rangeEnd = endParam ? parseDateParam(endParam) : defaults.endDate;

  if (!rangeStart || !rangeEnd) {
    return NextResponse.json(
      { error: "Invalid startDate or endDate (expected YYYY-MM-DD)" },
      { status: 400 }
    );
  }

  if (rangeEnd.getTime() < rangeStart.getTime()) {
    return NextResponse.json(
      { error: "endDate must be on or after startDate" },
      { status: 400 }
    );
  }

  const overview = await getScopedCapacityOverview({
    actorUserId: auth.user.id,
    rangeStart,
    rangeEnd,
    filterOrgUnitId: orgUnitId,
  });

  if (!overview) {
    return NextResponse.json(
      { error: "Forbidden: requested orgUnitId is outside your scope" },
      { status: 403 }
    );
  }

  return NextResponse.json({
    range: overview.range,
    summary: overview.summary,
    people: overview.people,
    weightedMembers: overview.weightedMembers,
  });
}
