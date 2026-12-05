import { NextResponse } from "next/server";
import {
  getDefaultWeekRange,
  getUserUtilizationDrilldown,
  parseDateParam,
} from "@/lib/capacity";
import { getAccessibleUserIds, requireAuth } from "@/lib/rbac";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const accessibleUserIds = await getAccessibleUserIds(auth.user.id);
  if (!accessibleUserIds.includes(id)) {
    return NextResponse.json(
      { error: "Forbidden: user is outside your reporting scope" },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(request.url);
  const startParam = searchParams.get("startDate");
  const endParam = searchParams.get("endDate");
  const defaults = getDefaultWeekRange();

  const rangeStart = startParam
    ? parseDateParam(startParam)
    : defaults.startDate;
  const rangeEnd = endParam ? parseDateParam(endParam) : defaults.endDate;

  if (!rangeStart || !rangeEnd || rangeEnd.getTime() < rangeStart.getTime()) {
    return NextResponse.json(
      { error: "Invalid startDate or endDate (expected YYYY-MM-DD)" },
      { status: 400 }
    );
  }

  const drilldown = await getUserUtilizationDrilldown({
    targetUserId: id,
    rangeStart,
    rangeEnd,
  });

  if (!drilldown) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  return NextResponse.json(drilldown);
}
