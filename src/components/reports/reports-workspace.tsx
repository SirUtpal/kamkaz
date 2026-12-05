"use client";

import React, { useState } from "react";
import { Download, FileSpreadsheet, FileText } from "lucide-react";
import type {
  AtRiskReportRow,
  ReportDataset,
  TimesheetReportRow,
  UtilizationReportRow,
  WorkloadReportRow,
} from "@/lib/reports";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface OrgUnitOption {
  id: string;
  code: string;
  name: string;
  type: string;
}

interface ReportsWorkspaceProps {
  initialRange: { startDate: string; endDate: string };
  defaultWeekRange: { startDate: string; endDate: string };
  nextWeekRange: { startDate: string; endDate: string };
  currentMonthRange: { startDate: string; endDate: string };
  orgUnits: OrgUnitOption[];
  initialDatasets: {
    utilization: UtilizationReportRow[];
    workload: WorkloadReportRow[];
    timesheets: TimesheetReportRow[];
    "at-risk": AtRiskReportRow[];
  };
}

export function ReportsWorkspaceClient({
  initialRange,
  defaultWeekRange,
  nextWeekRange,
  currentMonthRange,
  orgUnits,
  initialDatasets,
}: ReportsWorkspaceProps) {
  const [range, setRange] = useState(initialRange);
  const [periodPreset, setPeriodPreset] = useState<string>("week");
  const [orgUnitId, setOrgUnitId] = useState<string>("");
  const [activeDataset, setActiveDataset] =
    useState<ReportDataset>("utilization");
  const [datasets, setDatasets] = useState(initialDatasets);
  const [loading, setLoading] = useState(false);
  const [downloadingFormat, setDownloadingFormat] = useState<
    "csv" | "xlsx" | null
  >(null);
  const [error, setError] = useState<string | null>(null);

  async function refreshReports(
    startDate: string,
    endDate: string,
    nextOrgUnitId: string
  ) {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ startDate, endDate });
      if (nextOrgUnitId) params.set("orgUnitId", nextOrgUnitId);
      const res = await fetch(`/api/reports?${params.toString()}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to load report preview");
        return;
      }
      setRange(data.range);
      setDatasets(data.datasets);
    } catch {
      setError("Network error loading reports");
    } finally {
      setLoading(false);
    }
  }

  function handlePresetChange(preset: string) {
    setPeriodPreset(preset);
    const target =
      preset === "next-week"
        ? nextWeekRange
        : preset === "month"
          ? currentMonthRange
          : defaultWeekRange;
    refreshReports(target.startDate, target.endDate, orgUnitId);
  }

  async function handleExport(format: "csv" | "xlsx") {
    setDownloadingFormat(format);
    setError(null);
    try {
      const params = new URLSearchParams({
        dataset: activeDataset,
        format,
        startDate: range.startDate,
        endDate: range.endDate,
      });
      if (orgUnitId) params.set("orgUnitId", orgUnitId);

      const res = await fetch(`/api/reports/export?${params.toString()}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setError(err.error ?? `Failed to export ${format.toUpperCase()}`);
        return;
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `kamkaz-${activeDataset}-${range.startDate}-to-${range.endDate}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setError(`Network error exporting ${format.toUpperCase()}`);
    } finally {
      setDownloadingFormat(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Executive Reports &amp; Exports
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Preview RBAC-scoped utilization, workload, timesheet, and at-risk
            datasets and download CSV or Excel workbooks
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={downloadingFormat !== null}
            onClick={() => handleExport("csv")}
            data-testid="export-csv-btn"
            className="h-9 text-xs gap-1.5"
          >
            <FileText className="h-3.5 w-3.5 text-slate-600" />
            {downloadingFormat === "csv" ? "Exporting..." : "Export CSV"}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={downloadingFormat !== null}
            onClick={() => handleExport("xlsx")}
            data-testid="export-xlsx-btn"
            className="h-9 bg-[#0F766E] hover:bg-[#115E59] text-white text-xs gap-1.5"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            {downloadingFormat === "xlsx"
              ? "Exporting..."
              : "Export Excel (.xlsx)"}
          </Button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700"
        >
          {error}
        </div>
      )}

      {/* Filter Bar */}
      <Card className="border-slate-200 shadow-xs">
        <CardContent className="pt-4">
          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="Report Period"
              value={periodPreset}
              onChange={(e) => handlePresetChange(e.target.value)}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
            >
              <option value="week">Current Week</option>
              <option value="next-week">Next Week</option>
              <option value="month">Current Month</option>
            </select>

            <div className="flex items-center gap-1.5 text-xs text-slate-600">
              <input
                type="date"
                aria-label="Report Start Date"
                value={range.startDate}
                onChange={(e) => {
                  setPeriodPreset("custom");
                  refreshReports(e.target.value, range.endDate, orgUnitId);
                }}
                className="rounded-md border border-slate-200 px-2 py-1 text-xs"
              />
              <span>to</span>
              <input
                type="date"
                aria-label="Report End Date"
                value={range.endDate}
                onChange={(e) => {
                  setPeriodPreset("custom");
                  refreshReports(range.startDate, e.target.value, orgUnitId);
                }}
                className="rounded-md border border-slate-200 px-2 py-1 text-xs"
              />
            </div>

            <select
              aria-label="Report OrgUnit Filter"
              value={orgUnitId}
              onChange={(e) => {
                setOrgUnitId(e.target.value);
                refreshReports(range.startDate, range.endDate, e.target.value);
              }}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
            >
              <option value="">All Accessible Units</option>
              {orgUnits.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.type})
                </option>
              ))}
            </select>

            {loading && (
              <span className="text-xs text-slate-400">Updating...</span>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Dataset Tabs */}
      <Tabs
        value={activeDataset}
        onValueChange={(val) => setActiveDataset(val as ReportDataset)}
        className="space-y-4"
      >
        <TabsList className="bg-slate-100 p-1 flex-wrap h-auto">
          <TabsTrigger value="utilization" className="px-3 text-xs font-medium">
            Utilization ({datasets.utilization.length})
          </TabsTrigger>
          <TabsTrigger value="workload" className="px-3 text-xs font-medium">
            Workload Distribution ({datasets.workload.length})
          </TabsTrigger>
          <TabsTrigger value="timesheets" className="px-3 text-xs font-medium">
            Timesheet Summary ({datasets.timesheets.length})
          </TabsTrigger>
          <TabsTrigger value="at-risk" className="px-3 text-xs font-medium">
            At-Risk Work ({datasets["at-risk"].length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="utilization">
          <Card className="border-slate-200 shadow-xs">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-sm font-semibold">
                    Employee Utilization Report
                  </CardTitle>
                  <CardDescription className="text-xs">
                    {range.startDate} to {range.endDate}
                  </CardDescription>
                </div>
                <Download className="h-4 w-4 text-slate-400" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="rounded-lg border border-slate-200 overflow-x-auto">
                <Table>
                  <TableHeader className="bg-slate-50/80">
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      <TableHead>Centre</TableHead>
                      <TableHead className="text-right">Avail Hrs</TableHead>
                      <TableHead className="text-right">Planned Hrs</TableHead>
                      <TableHead className="text-right">Actual Hrs</TableHead>
                      <TableHead className="text-right">Plan %</TableHead>
                      <TableHead className="text-right">Actual %</TableHead>
                      <TableHead>Band</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {datasets.utilization.map((r) => (
                      <TableRow key={r.employeeCode}>
                        <TableCell className="text-xs">
                          <span className="font-mono text-slate-500 mr-1.5">
                            {r.employeeCode}
                          </span>
                          <span className="font-medium text-slate-900">
                            {r.name}
                          </span>
                        </TableCell>
                        <TableCell className="text-xs text-slate-600">
                          {r.centre}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          {r.availableHours.toFixed(1)}h
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          {r.plannedHours.toFixed(1)}h
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          {r.actualHours.toFixed(1)}h
                        </TableCell>
                        <TableCell
                          className={`text-right font-mono text-xs font-semibold ${
                            r.plannedUtilizationPct > 100 ? "text-rose-600" : ""
                          }`}
                        >
                          {r.plannedUtilizationPct.toFixed(0)}%
                        </TableCell>
                        <TableCell
                          className={`text-right font-mono text-xs font-semibold ${
                            r.actualUtilizationPct > 100
                              ? "text-rose-600"
                              : "text-slate-700"
                          }`}
                        >
                          {r.actualUtilizationPct.toFixed(0)}%
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={`text-[10px] ${
                              r.band === "OVERLOADED"
                                ? "border-rose-200 bg-rose-50 text-rose-700 font-semibold"
                                : ""
                            }`}
                          >
                            {r.band}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="workload">
          <Card className="border-slate-200 shadow-xs">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold">
                OrgUnit Workload Distribution
              </CardTitle>
              <CardDescription className="text-xs">
                Matrix-weighted roll-ups per Centre, Department, Team, and
                Sub-Team
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="rounded-lg border border-slate-200 overflow-x-auto">
                <Table>
                  <TableHeader className="bg-slate-50/80">
                    <TableRow>
                      <TableHead>Unit</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead className="text-right">Headcount</TableHead>
                      <TableHead className="text-right">Avail Hrs</TableHead>
                      <TableHead className="text-right">Planned Hrs</TableHead>
                      <TableHead className="text-right">Actual Hrs</TableHead>
                      <TableHead className="text-right">Util %</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {datasets.workload.map((w) => (
                      <TableRow key={w.code}>
                        <TableCell className="text-xs">
                          <span className="font-mono text-slate-400 mr-1.5">
                            {w.code}
                          </span>
                          <span className="font-medium text-slate-900">
                            {w.name}
                          </span>
                        </TableCell>
                        <TableCell className="text-xs text-slate-600">
                          {w.type}
                        </TableCell>
                        <TableCell className="text-right text-xs">
                          {w.headcount}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          {w.availableHours.toFixed(1)}h
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          {w.plannedHours.toFixed(1)}h
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          {w.actualHours.toFixed(1)}h
                        </TableCell>
                        <TableCell
                          className={`text-right font-mono text-xs font-semibold ${
                            w.plannedUtilizationPct > 100 ? "text-rose-600" : ""
                          }`}
                        >
                          {w.plannedUtilizationPct.toFixed(1)}%
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="timesheets">
          <Card className="border-slate-200 shadow-xs">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold">
                Timesheet Summary by Employee
              </CardTitle>
              <CardDescription className="text-xs">
                Breakdown across Draft, Submitted, Approved, and Rejected
                entries
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="rounded-lg border border-slate-200 overflow-x-auto">
                <Table>
                  <TableHeader className="bg-slate-50/80">
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      <TableHead>Centre</TableHead>
                      <TableHead className="text-right">Draft</TableHead>
                      <TableHead className="text-right">Submitted</TableHead>
                      <TableHead className="text-right">Approved</TableHead>
                      <TableHead className="text-right">Rejected</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {datasets.timesheets.map((ts) => (
                      <TableRow key={ts.employeeCode}>
                        <TableCell className="text-xs">
                          <span className="font-mono text-slate-500 mr-1.5">
                            {ts.employeeCode}
                          </span>
                          <span className="font-medium text-slate-900">
                            {ts.name}
                          </span>
                        </TableCell>
                        <TableCell className="text-xs text-slate-600">
                          {ts.centre}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          {ts.draftHours.toFixed(1)}h
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          {ts.submittedHours.toFixed(1)}h
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs font-semibold text-emerald-700">
                          {ts.approvedHours.toFixed(1)}h
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs text-rose-700">
                          {ts.rejectedHours.toFixed(1)}h
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs font-bold">
                          {ts.totalLoggedHours.toFixed(1)}h
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="at-risk">
          <Card className="border-slate-200 shadow-xs">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold">
                At-Risk Work &amp; Overloaded Staff
              </CardTitle>
              <CardDescription className="text-xs">
                Overloaded team members (&gt;95%), overdue deliverables, and
                48h-risk tasks
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="rounded-lg border border-slate-200 overflow-x-auto">
                <Table>
                  <TableHeader className="bg-slate-50/80">
                    <TableRow>
                      <TableHead>Category</TableHead>
                      <TableHead>Ref</TableHead>
                      <TableHead>Item / Person</TableHead>
                      <TableHead>Task Type</TableHead>
                      <TableHead>Team / Centre</TableHead>
                      <TableHead>Severity</TableHead>
                      <TableHead>Metric</TableHead>
                      <TableHead>Details</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {datasets["at-risk"].length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={8}
                          className="text-center py-8 text-sm text-slate-500"
                        >
                          No at-risk tasks or overloaded employees in scope.
                        </TableCell>
                      </TableRow>
                    ) : (
                      datasets["at-risk"].map((item, idx) => (
                        <TableRow key={`${item.category}-${item.reference}-${idx}`}>
                          <TableCell className="text-xs font-medium">
                            {item.category}
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            {item.reference}
                          </TableCell>
                          <TableCell className="text-xs font-medium text-slate-900">
                            {item.titleOrName}
                          </TableCell>
                          <TableCell className="text-xs text-slate-600">
                            {item.taskType ?? "—"}
                          </TableCell>
                          <TableCell className="text-xs text-slate-600">
                            {item.teamOrCentre}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                item.severity === "CRITICAL"
                                  ? "destructive"
                                  : "outline"
                              }
                              className="text-[10px]"
                            >
                              {item.severity}
                            </Badge>
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            {item.metric}
                          </TableCell>
                          <TableCell className="text-xs text-slate-600">
                            {item.details}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
