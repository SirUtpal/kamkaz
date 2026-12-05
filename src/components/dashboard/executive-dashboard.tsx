"use client";

import React, { useState } from "react";
import Link from "next/link";
import type { SystemRole, TaskStatus } from "@prisma/client";
import {
  Activity,
  AlertTriangle,
  BellRing,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Gauge,
  ListTodo,
  ShieldCheck,
} from "lucide-react";
import type { OrgTreeNode } from "@/lib/org-tree";
import type { DashboardPeriod } from "@/lib/dashboard";
import type { UtilizationBand } from "@/lib/capacity";
import { OrgTree } from "@/components/dashboard/org-tree";
import {
  isContributorOnlyRole,
  isDirectorOrAbove,
  SYSTEM_ROLE_LABELS,
} from "@/lib/permissions";
import { UtilizationDrilldownDrawer } from "@/components/org/utilization-drilldown-drawer";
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

interface DashboardData {
  period: DashboardPeriod;
  range: { startDate: string; endDate: string };
  kpis: {
    availableCapacityHours: number;
    standardHours: number;
    deductionHours: number;
    plannedHours: number;
    actualHours: number;
    plannedUtilizationPct: number;
    actualUtilizationPct: number;
    activeTasksCount: number;
    overdueTasksCount: number;
    completedTasksCount: number;
    totalTasksCount: number;
    pendingLeavesCount: number;
    pendingTimesheetsCount: number;
    pendingTaskApprovalsCount?: number;
    pendingApprovalsTotal: number;
    unresolvedAlertsCount: number;
    criticalAlertsCount: number;
  };
  utilizationBands: {
    underUtilized: number;
    optimal: number;
    overloaded: number;
    total: number;
  };
  teamUtilization?: Array<{
    userId: string;
    employeeCode: string;
    name: string;
    role: SystemRole;
    designation: string | null;
    primaryCentreName: string | null;
    managerName: string | null;
    availableHours: number;
    plannedHours: number;
    actualHours: number;
    plannedUtilizationPct: number;
    band: UtilizationBand;
  }>;
  taskStatusBreakdown: Array<{ status: TaskStatus; count: number }>;
  watchlist: Array<{
    kind: "OVERLOADED" | "OVERDUE" | "AT_RISK";
    code: string;
    title: string;
    context: string;
    severity: "CRITICAL" | "WARNING";
    metric: string;
    href: string;
  }>;
  orgTreeRoots: OrgTreeNode[];
  orgUnits: Array<{ id: string; code: string; name: string; type: string }>;
  scopeInfo: {
    accessibleOrgUnitCount: number;
    accessibleUserCount: number;
    skillCount: number;
    holidayCount: number;
  };
}

interface ExecutiveDashboardProps {
  currentUser: {
    name: string;
    role: SystemRole;
    primaryCentreName: string | null;
  };
  initialData: DashboardData;
}

const ROLE_SCOPE_DESCRIPTIONS: Record<SystemRole, string> = {
  ACADEMIC_HEAD:
    "Pan-IOI executive view across all 4 centres, role hierarchy, and workloads.",
  DIRECTOR:
    "Centre-wide executive view across B.Tech, PW Skills, Facilities, and SST verticals.",
  HOD: "Department & track subtree view including direct reports and faculty capacity.",
  ACADEMIC_COORDINATOR:
    "Academic operations & task coordination view across scoped centre tracks.",
  FACULTY:
    "Personal teaching & curriculum capacity, assigned tasks, timesheets, and leave status.",
  FACILITY_MANAGER:
    "Personal facilities operations capacity, assigned tasks, timesheets, and leave status.",
  SST_MEMBER:
    "Personal Student Success Team capacity, assigned tasks, timesheets, and leave status.",
};

const TASK_BAR_COLOR: Record<TaskStatus, string> = {
  TODO: "bg-slate-400",
  IN_PROGRESS: "bg-sky-500",
  IN_REVIEW: "bg-teal-600",
  BLOCKED: "bg-rose-500",
  COMPLETED: "bg-emerald-500",
  CANCELLED: "bg-slate-300",
};

export function ExecutiveDashboardClient({
  currentUser,
  initialData,
}: ExecutiveDashboardProps) {
  const [data, setData] = useState<DashboardData>(initialData);
  const [period, setPeriod] = useState<DashboardPeriod>(initialData.period);
  const [orgUnitId, setOrgUnitId] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [showOrgTree, setShowOrgTree] = useState(
    isDirectorOrAbove(currentUser.role)
  );
  const [drilldownUserId, setDrilldownUserId] = useState<string | null>(null);

  async function refreshDashboard(
    nextPeriod: DashboardPeriod,
    nextOrgUnitId: string
  ) {
    setLoading(true);
    try {
      const params = new URLSearchParams({ period: nextPeriod });
      if (nextOrgUnitId) params.set("orgUnitId", nextOrgUnitId);
      const res = await fetch(`/api/dashboard?${params.toString()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const next = await res.json();
        setData(next);
      }
    } finally {
      setLoading(false);
    }
  }

  const bandTotal = Math.max(1, data.utilizationBands.total);
  const maxTaskCount = Math.max(
    1,
    ...data.taskStatusBreakdown.map((item) => item.count)
  );

  return (
    <div className="space-y-6">
      {/* Role-Scoped Welcome & Filter Bar */}
      <div
        data-testid="role-scope-banner"
        className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-teal-200 bg-[#F0FDFA] px-5 py-4"
      >
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0F766E] text-white">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-sm font-semibold text-slate-900">
                Welcome back, {currentUser.name}
              </h1>
              <Badge className="bg-[#0F766E] text-white hover:bg-[#0F766E] text-xs">
                {SYSTEM_ROLE_LABELS[currentUser.role]}
              </Badge>
              {currentUser.primaryCentreName && (
                <Badge
                  variant="outline"
                  className="bg-white text-slate-700 border-slate-200 text-xs"
                >
                  {currentUser.primaryCentreName}
                </Badge>
              )}
              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-medium">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                Live DB
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              {ROLE_SCOPE_DESCRIPTIONS[currentUser.role]}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge
            variant="outline"
            data-testid="scoped-org-count"
            className="bg-white text-slate-800 border-slate-200 font-medium px-2.5 py-1 text-xs"
          >
            {data.scopeInfo.accessibleOrgUnitCount} Accessible OrgUnits
          </Badge>
          <Badge
            variant="outline"
            data-testid="scoped-user-count"
            className="bg-white text-slate-800 border-slate-200 font-medium px-2.5 py-1 text-xs"
          >
            {data.scopeInfo.accessibleUserCount} Accessible Team Members
          </Badge>
        </div>
      </div>

      {/* Period & Scope Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-2xs">
            {(
              [
                ["week", "Current Week"],
                ["next-week", "Next Week"],
                ["month", "Current Month"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                disabled={loading}
                onClick={() => {
                  setPeriod(key);
                  refreshDashboard(key, orgUnitId);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-all duration-150 cursor-pointer ${
                  period === key
                    ? "bg-[#0F766E] text-white shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <span className="font-mono text-xs text-slate-500">
            {data.range.startDate} → {data.range.endDate}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {data.orgUnits.length > 1 && (
            <select
              aria-label="Filter Dashboard by Centre or Team"
              value={orgUnitId}
              disabled={loading}
              onChange={(e) => {
                setOrgUnitId(e.target.value);
                refreshDashboard(period, e.target.value);
              }}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
            >
              <option value="">All Accessible Centres &amp; Teams</option>
              {data.orgUnits.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.type})
                </option>
              ))}
            </select>
          )}
          {loading && (
            <span className="text-xs text-slate-400">Refreshing...</span>
          )}
        </div>
      </div>

      {/* 5 Executive KPI Cards */}
      <section
        aria-label="Executive Dashboard KPIs"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5"
      >
        <Card className="border-slate-200 shadow-xs hover:border-slate-300 transition-colors">
          <CardHeader className="pb-1 flex flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-slate-500">
              Available Capacity
            </CardTitle>
            <Activity className="h-4 w-4 text-[#0F766E]" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-slate-900 tabular-nums">
              {data.kpis.availableCapacityHours.toFixed(1)}h
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              Std {data.kpis.standardHours.toFixed(0)}h −{" "}
              {data.kpis.deductionHours.toFixed(1)}h off
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-xs hover:border-slate-300 transition-colors">
          <CardHeader className="pb-1 flex flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-slate-500">
              Planned vs Actual
            </CardTitle>
            <Gauge className="h-4 w-4 text-sky-600" />
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap items-baseline gap-2">
              <div
                className={`text-2xl font-bold tabular-nums ${
                  data.kpis.plannedUtilizationPct > 100
                    ? "text-rose-700"
                    : "text-slate-900"
                }`}
              >
                {data.kpis.plannedUtilizationPct.toFixed(0)}%{" "}
                <span
                  className={`text-sm font-medium tabular-nums ${
                    data.kpis.actualUtilizationPct > 100
                      ? "text-rose-600 font-semibold"
                      : "text-slate-400"
                  }`}
                >
                  / {data.kpis.actualUtilizationPct.toFixed(0)}%
                </span>
              </div>
              {(data.kpis.plannedUtilizationPct > 100 ||
                data.kpis.actualUtilizationPct > 100) && (
                <Badge variant="destructive" className="text-[10px] px-1.5 h-5">
                  Overloaded
                </Badge>
              )}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              {data.kpis.plannedHours.toFixed(1)}h plan ·{" "}
              {data.kpis.actualHours.toFixed(1)}h actual
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-xs hover:border-slate-300 transition-colors">
          <CardHeader className="pb-1 flex flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-slate-500">
              Active vs Overdue
            </CardTitle>
            <ListTodo className="h-4 w-4 text-amber-600" />
          </CardHeader>
          <CardContent>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-900 tabular-nums">
                {data.kpis.activeTasksCount}
              </span>
              {data.kpis.overdueTasksCount > 0 && (
                <Badge variant="destructive" className="text-[10px] px-1.5 h-5">
                  {data.kpis.overdueTasksCount} Overdue
                </Badge>
              )}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              {data.kpis.completedTasksCount} completed of{" "}
              {data.kpis.totalTasksCount}
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-xs hover:border-slate-300 transition-colors">
          <CardHeader className="pb-1 flex flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-slate-500">
              Pending Approvals
            </CardTitle>
            <CheckSquare className="h-4 w-4 text-emerald-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-slate-900 tabular-nums">
              {data.kpis.pendingApprovalsTotal}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              {data.kpis.pendingLeavesCount} leaves ·{" "}
              {data.kpis.pendingTimesheetsCount} timesheets
              {typeof data.kpis.pendingTaskApprovalsCount === "number" && (
                <>
                  {" · "}
                  <Link
                    href="/tasks?tab=approvals"
                    className="text-[#0F766E] hover:underline font-medium"
                  >
                    {data.kpis.pendingTaskApprovalsCount} tasks
                  </Link>
                </>
              )}
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-xs hover:border-slate-300 transition-colors">
          <CardHeader className="pb-1 flex flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-slate-500">
              Unresolved Alerts
            </CardTitle>
            <BellRing className="h-4 w-4 text-rose-600" />
          </CardHeader>
          <CardContent>
            <div className="flex items-baseline gap-2">
              <Link
                href="/alerts"
                className="text-2xl font-bold text-slate-900 hover:text-[#0F766E] tabular-nums"
              >
                {data.kpis.unresolvedAlertsCount}
              </Link>
              {data.kpis.criticalAlertsCount > 0 && (
                <span className="text-xs font-semibold text-rose-600 tabular-nums">
                  {data.kpis.criticalAlertsCount} Critical
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              <Link href="/alerts" className="text-[#0F766E] hover:underline">
                Triage in Alerts →
              </Link>
            </p>
          </CardContent>
        </Card>
      </section>

      {/* Visual Utilization & Task Breakdown Charts */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="border-slate-200 shadow-xs">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold text-slate-900">
              Utilization Band Distribution
            </CardTitle>
            <CardDescription className="text-xs">
              Team capacity health across {data.utilizationBands.total} scoped
              member{data.utilizationBands.total === 1 ? "" : "s"}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {[
              {
                label: "Under-utilized (< 75%)",
                count: data.utilizationBands.underUtilized,
                color: "bg-emerald-500",
                text: "text-emerald-700",
              },
              {
                label: "Optimal (75% – 95%)",
                count: data.utilizationBands.optimal,
                color: "bg-sky-500",
                text: "text-sky-700",
              },
              {
                label: "Overloaded (> 95%)",
                count: data.utilizationBands.overloaded,
                color: "bg-rose-500",
                text: "text-rose-700",
              },
            ].map((band) => {
              const pct = Math.round((band.count / bandTotal) * 100);
              return (
                <div key={band.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">
                      {band.label}
                    </span>
                    <span className={`font-semibold ${band.text}`}>
                      {band.count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${band.color}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-xs">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold text-slate-900">
              Task Status Distribution
            </CardTitle>
            <CardDescription className="text-xs">
              Scoped delivery pipeline across {data.kpis.totalTasksCount} tasks
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.taskStatusBreakdown.map((item) => {
              const widthPct = Math.round((item.count / maxTaskCount) * 100);
              return (
                <div key={item.status} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">
                      {item.status}
                    </span>
                    <span className="font-mono font-semibold text-slate-900">
                      {item.count}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${TASK_BAR_COLOR[item.status]}`}
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>

      {/* At-Risk & Overloaded Watchlist */}
      <Card className="border-slate-200 shadow-xs">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-rose-600" />
              <div>
                <CardTitle className="text-sm font-semibold text-slate-900">
                  At-Risk &amp; Overloaded Watchlist
                </CardTitle>
                <CardDescription className="text-xs">
                  Employees exceeding 95% utilization and overdue / imminent
                  deliverables
                </CardDescription>
              </div>
            </div>
            <Badge variant="outline" className="text-xs">
              {data.watchlist.length} Item
              {data.watchlist.length === 1 ? "" : "s"}
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          {data.watchlist.length === 0 ? (
            <p className="text-sm text-slate-500 py-4 text-center">
              No overloaded staff or overdue deliverables in this scope.
            </p>
          ) : (
            <div className="rounded-lg border border-slate-200 overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50/80">
                  <TableRow>
                    <TableHead>Type</TableHead>
                    <TableHead>Ref</TableHead>
                    <TableHead>Item / Employee</TableHead>
                    <TableHead>Context</TableHead>
                    <TableHead>Severity</TableHead>
                    <TableHead className="text-right">Metric</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.watchlist.slice(0, 12).map((item, idx) => (
                    <TableRow key={`${item.kind}-${item.code}-${idx}`}>
                      <TableCell className="text-xs font-medium">
                        {item.kind}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        <Link
                          href={item.href}
                          className="text-[#0F766E] hover:underline font-semibold"
                        >
                          {item.code}
                        </Link>
                      </TableCell>
                      <TableCell className="text-xs font-medium text-slate-900">
                        {item.title}
                      </TableCell>
                      <TableCell className="text-xs text-slate-600">
                        {item.context}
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
                      <TableCell className="text-right font-mono text-xs text-slate-700">
                        {item.metric}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Collapsible Organization Hierarchy Tree */}
      <Card id="org-tree" className="border-slate-200 shadow-xs">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-sm font-semibold text-slate-900">
                Organization Hierarchy Snapshot
              </CardTitle>
              <CardDescription className="text-xs">
                {data.scopeInfo.skillCount} skills · {data.scopeInfo.holidayCount}{" "}
                holidays · {data.orgTreeRoots.length} scoped root unit
                {data.orgTreeRoots.length === 1 ? "" : "s"}
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowOrgTree((v) => !v)}
              className="h-8 text-xs gap-1"
            >
              {showOrgTree ? (
                <>
                  <ChevronUp className="h-3.5 w-3.5" />
                  Hide Tree
                </>
              ) : (
                <>
                  <ChevronDown className="h-3.5 w-3.5" />
                  Show Tree
                </>
              )}
            </Button>
          </div>
        </CardHeader>
        {showOrgTree && (
          <CardContent>
            <OrgTree roots={data.orgTreeRoots} />
          </CardContent>
        )}
      </Card>

      {/* Team Utilization Drill-Down (Leadership & Coordinators) */}
      {!isContributorOnlyRole(currentUser.role) &&
        data.teamUtilization &&
        data.teamUtilization.length > 0 && (
          <Card className="border-slate-200 shadow-xs">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-sm font-semibold text-slate-900">
                    Team Utilization Drill-Down
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Click any direct or indirect report to inspect active
                    tasks driving their utilization percentage
                  </CardDescription>
                </div>
                <Badge variant="outline" className="text-xs">
                  {data.teamUtilization.length} Reports
                </Badge>
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {data.teamUtilization.slice(0, 18).map((person) => (
                  <button
                    key={person.userId}
                    type="button"
                    onClick={() => setDrilldownUserId(person.userId)}
                    data-testid={`dashboard-drilldown-${person.employeeCode}`}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3 text-left hover:border-teal-300 hover:bg-teal-50/35 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#0F766E] hover:underline truncate">
                        {person.name}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {person.employeeCode} ·{" "}
                        {person.primaryCentreName ??
                          SYSTEM_ROLE_LABELS[person.role]}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {person.plannedHours.toFixed(1)}h /{" "}
                        {person.availableHours.toFixed(1)}h avail
                      </div>
                    </div>
                    <Badge
                      variant="outline"
                      className={`text-[11px] font-semibold shrink-0 ${
                        person.band === "OVERLOADED"
                          ? "bg-rose-50 text-rose-700 border-rose-200"
                          : person.band === "OPTIMAL"
                            ? "bg-sky-50 text-sky-700 border-sky-200"
                            : "bg-emerald-50 text-emerald-700 border-emerald-200"
                      }`}
                    >
                      {person.plannedUtilizationPct.toFixed(0)}% utilized
                    </Badge>
                  </button>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

      <UtilizationDrilldownDrawer
        userId={drilldownUserId}
        startDate={data.range.startDate}
        endDate={data.range.endDate}
        onClose={() => setDrilldownUserId(null)}
      />
    </div>
  );
}
