import { NextResponse } from "next/server";
import { SystemRole } from "@prisma/client";
import { getDefaultWeekRange, parseDateParam } from "@/lib/capacity";
import { hasPermission, requireAuth } from "@/lib/rbac";
import {
  generateScopedReportDatasets,
  serializeDatasetToCsv,
  serializeDatasetToXlsx,
  type ReportDataset,
} from "@/lib/reports";

const VALID_DATASETS: ReportDataset[] = [
  "utilization",
  "workload",
  "timesheets",
  "at-risk",
];

export async function GET(request: Request) {
  const auth = await requireAuth([
    SystemRole.ACADEMIC_HEAD,
    SystemRole.DIRECTOR,
  ]);
  if (auth.error) return auth.error;

  if (!hasPermission(auth.user.systemRole, "reports:view")) {
    return NextResponse.json(
      {
        error:
          "Forbidden: reports export requires Director or Academic Head role",
      },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(request.url);
  const datasetParam = (searchParams.get("dataset") ??
    "utilization") as ReportDataset;
  const formatParam = (searchParams.get("format") ?? "csv").toLowerCase();
  const startParam = searchParams.get("startDate");
  const endParam = searchParams.get("endDate");
  const orgUnitIdParam = searchParams.get("orgUnitId") || undefined;

  if (!VALID_DATASETS.includes(datasetParam)) {
    return NextResponse.json(
      {
        error:
          "Invalid dataset (expected utilization, workload, timesheets, or at-risk)",
      },
      { status: 400 }
    );
  }

  if (formatParam !== "csv" && formatParam !== "xlsx") {
    return NextResponse.json(
      { error: "Invalid format (expected csv or xlsx)" },
      { status: 400 }
    );
  }

  const defaults = getDefaultWeekRange();
  const rangeStart = startParam ? parseDateParam(startParam) : defaults.startDate;
  const rangeEnd = endParam ? parseDateParam(endParam) : defaults.endDate;

  if (!rangeStart || !rangeEnd || rangeEnd.getTime() < rangeStart.getTime()) {
    return NextResponse.json(
      { error: "Invalid startDate or endDate (expected YYYY-MM-DD)" },
      { status: 400 }
    );
  }

  const reportData = await generateScopedReportDatasets({
    actorUserId: auth.user.id,
    actorRole: auth.user.systemRole,
    rangeStart,
    rangeEnd,
    orgUnitId: orgUnitIdParam,
  });

  if (!reportData) {
    return NextResponse.json(
      { error: "Forbidden: requested orgUnitId is outside your scope" },
      { status: 403 }
    );
  }

  const rows = reportData.datasets[datasetParam] as unknown as Array<
    Record<string, unknown>
  >;
  const filenameBase = `kamkaz-${datasetParam}-${reportData.range.startDate}-to-${reportData.range.endDate}`;

  if (formatParam === "csv") {
    const csvBuffer = serializeDatasetToCsv(rows);
    return new NextResponse(new Uint8Array(csvBuffer), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filenameBase}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const xlsxBuffer = serializeDatasetToXlsx(datasetParam, rows);
  return new NextResponse(new Uint8Array(xlsxBuffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filenameBase}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
