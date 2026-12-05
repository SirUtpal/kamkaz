import { NextResponse } from "next/server";
import { getExecutiveDashboardData, type DashboardPeriod } from "@/lib/dashboard";
import { requireAuth } from "@/lib/rbac";

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const { searchParams } = new URL(request.url);
  const periodParam = searchParams.get("period") ?? "week";
  const orgUnitIdParam = searchParams.get("orgUnitId") || undefined;

  const validPeriods: DashboardPeriod[] = ["week", "next-week", "month"];
  const period: DashboardPeriod = validPeriods.includes(
    periodParam as DashboardPeriod
  )
    ? (periodParam as DashboardPeriod)
    : "week";

  const data = await getExecutiveDashboardData({
    actorUserId: auth.user.id,
    actorRole: auth.user.systemRole,
    period,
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
