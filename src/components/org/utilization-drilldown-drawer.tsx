"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import type { TaskPriority, TaskStatus, TaskType } from "@prisma/client";
import {
  AlertTriangle,
  Calendar,
  Clock,
  ExternalLink,
  Gauge,
  Layers,
  X,
} from "lucide-react";
import type { UserUtilizationDrilldownResult } from "@/lib/capacity";
import { SYSTEM_ROLE_LABELS } from "@/lib/permissions";
import { TASK_TYPE_META } from "@/lib/task-meta";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const PRIORITY_BADGE: Record<TaskPriority, string> = {
  LOW: "bg-slate-100 text-slate-700 border-slate-200",
  MEDIUM: "bg-sky-50 text-sky-700 border-sky-200",
  HIGH: "bg-amber-50 text-amber-800 border-amber-200",
  CRITICAL: "bg-rose-50 text-rose-700 border-rose-200",
};

const STATUS_BADGE: Record<TaskStatus, string> = {
  TODO: "bg-slate-100 text-slate-700 border-slate-200",
  IN_PROGRESS: "bg-sky-50 text-sky-700 border-sky-200",
  IN_REVIEW: "bg-[#F0FDFA] text-[#0F766E] border-teal-200",
  BLOCKED: "bg-rose-50 text-rose-700 border-rose-200",
  COMPLETED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  CANCELLED: "bg-slate-100 text-slate-400 border-slate-200",
};

export function UtilizationDrilldownDrawer({
  userId,
  startDate,
  endDate,
  onClose,
}: {
  userId: string | null;
  startDate?: string;
  endDate?: string;
  onClose: () => void;
}) {
  const [data, setData] = useState<UserUtilizationDrilldownResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;

    let cancelled = false;
    async function loadDrilldown() {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (startDate) params.set("startDate", startDate);
        if (endDate) params.set("endDate", endDate);
        const query = params.toString() ? `?${params.toString()}` : "";
        const res = await fetch(
          `/api/users/${encodeURIComponent(userId!)}/utilization-tasks${query}`,
          { cache: "no-store" }
        );
        const json = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setError(json.error ?? "Failed to load utilization details");
          return;
        }
        setData(json);
      } catch {
        if (!cancelled) {
          setError("Network error loading employee utilization breakdown");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadDrilldown();
    return () => {
      cancelled = true;
    };
  }, [userId, startDate, endDate]);

  if (!userId) return null;

  const activeData = data && data.user.id === userId ? data : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Employee Utilization Drill-Down"
      data-testid="utilization-drilldown-drawer"
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl h-full bg-white shadow-2xl border-l border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4 bg-slate-50/70">
          <div>
            <div className="flex items-center gap-2">
              <Gauge className="h-4 w-4 text-[#0F766E]" />
              <h2 className="text-base font-bold text-slate-900">
                {activeData
                  ? activeData.user.name
                  : "Loading Utilization Breakdown..."}
              </h2>
              {activeData && (
                <Badge variant="outline" className="text-[10px]">
                  {SYSTEM_ROLE_LABELS[activeData.user.role]}
                </Badge>
              )}
            </div>
            {activeData && (
              <p className="text-xs text-slate-500 mt-1">
                {activeData.user.employeeCode} ·{" "}
                {activeData.user.designation ??
                  SYSTEM_ROLE_LABELS[activeData.user.role]}{" "}
                ·{" "}
                {activeData.user.primaryCentreName ?? "PW-IOI"}
                {activeData.user.managerName
                  ? ` · Reports to ${activeData.user.managerName}`
                  : ""}
              </p>
            )}
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="Close Drill-Down"
            onClick={onClose}
            className="h-8 w-8 p-0 text-slate-500 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {loading && (
            <div className="py-12 text-center text-sm text-slate-500">
              Calculating workload contributions...
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700"
            >
              {error}
            </div>
          )}

          {activeData && !loading && (
            <>
              {/* Capacity & Utilization Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <div className="text-[11px] text-slate-500">
                    Weekly Capacity
                  </div>
                  <div className="text-lg font-bold text-slate-900 mt-0.5">
                    {activeData.capacity.availableHours.toFixed(1)}h
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Std {activeData.capacity.standardHours.toFixed(1)}h −{" "}
                    {(
                      activeData.capacity.holidayHours +
                      activeData.capacity.approvedLeaveHours
                    ).toFixed(1)}
                    h off
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <div className="text-[11px] text-slate-500">
                    Allocated Load
                  </div>
                  <div className="text-lg font-bold text-slate-900 mt-0.5">
                    {activeData.capacity.plannedHours.toFixed(1)}h
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Approved active tasks
                  </div>
                </div>

                <div
                  className={`rounded-lg border p-3 ${
                    activeData.capacity.actualUtilizationPct > 100
                      ? "border-rose-200 bg-rose-50/70"
                      : "border-slate-200 bg-slate-50/70"
                  }`}
                >
                  <div className="text-[11px] text-slate-500">
                    Actual Logged
                  </div>
                  <div
                    className={`text-lg font-bold mt-0.5 ${
                      activeData.capacity.actualUtilizationPct > 100
                        ? "text-rose-700"
                        : "text-[#0F766E]"
                    }`}
                  >
                    {activeData.capacity.actualHours.toFixed(1)}h
                  </div>
                  <div
                    className={`text-[10px] ${
                      activeData.capacity.actualUtilizationPct > 100
                        ? "font-semibold text-rose-700"
                        : "text-slate-400"
                    }`}
                  >
                    {activeData.capacity.actualUtilizationPct.toFixed(0)}% actual
                  </div>
                </div>

                <div
                  className={`rounded-lg border p-3 ${
                    activeData.capacity.band === "OVERLOADED"
                      ? "border-rose-200 bg-rose-50/70"
                      : activeData.capacity.band === "OPTIMAL"
                        ? "border-sky-200 bg-sky-50/70"
                        : "border-emerald-200 bg-emerald-50/70"
                  }`}
                >
                  <div className="text-[11px] text-slate-600">Utilization</div>
                  <div className="text-lg font-bold text-slate-900 mt-0.5 flex items-center gap-1.5">
                    {activeData.capacity.plannedUtilizationPct.toFixed(1)}%
                    {activeData.capacity.band === "OVERLOADED" && (
                      <AlertTriangle className="h-4 w-4 text-rose-600" />
                    )}
                  </div>
                  <div className="text-[10px] font-medium text-slate-600">
                    {activeData.capacity.band.replace("_", " ")}
                  </div>
                </div>
              </div>

              {/* Matrix Teams */}
              {activeData.user.teams.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-slate-500 flex items-center gap-1 mr-1">
                    <Layers className="h-3.5 w-3.5" />
                    Verticals:
                  </span>
                  {activeData.user.teams.map((team) => (
                    <Badge
                      key={team.orgUnitId}
                      variant="secondary"
                      className="text-[11px]"
                    >
                      {team.orgUnitName} · {team.allocationPercent}%
                    </Badge>
                  ))}
                </div>
              )}

              {/* Active Utilization-Driving Tasks */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                    Active Utilization-Driving Tasks (
                    {activeData.contributingTasks.length})
                  </h3>
                  <span className="font-mono text-[11px] text-slate-400">
                    {activeData.range.startDate} → {activeData.range.endDate}
                  </span>
                </div>

                {activeData.contributingTasks.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                    No approved active tasks contribute to planned utilization
                    in this window.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {activeData.contributingTasks.map((t) => {
                      const typeMeta =
                        TASK_TYPE_META[t.taskType as TaskType] ??
                        TASK_TYPE_META.OTHERS;
                      return (
                        <Link
                          key={t.id}
                          href={`/tasks/${t.id}`}
                          className="block rounded-lg border border-slate-200 bg-white p-3 hover:border-teal-300 hover:bg-[#F0FDFA]/20 transition-colors"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-[11px] font-semibold text-[#0F766E]">
                                  {t.code}
                                </span>
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] font-medium ${typeMeta.badgeClass}`}
                                >
                                  {typeMeta.label}
                                </Badge>
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] ${PRIORITY_BADGE[t.priority]}`}
                                >
                                  {t.priority}
                                </Badge>
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] ${STATUS_BADGE[t.status]}`}
                                >
                                  {t.status}
                                </Badge>
                              </div>

                              <div className="text-sm font-medium text-slate-900 flex items-center gap-1.5">
                                <span className="truncate">{t.title}</span>
                                <ExternalLink className="h-3 w-3 text-slate-400 shrink-0" />
                              </div>

                              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                                <span>{t.orgUnitName}</span>
                                <span className="inline-flex items-center gap-1 font-mono">
                                  <Calendar className="h-3 w-3" />
                                  Due {t.dueDate}
                                </span>
                                {t.assigneeCount > 1 && (
                                  <span className="text-[#0F766E] font-medium">
                                    Shared across {t.assigneeCount} assignees (
                                    {t.totalEstimatedHours}h total)
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="text-right shrink-0">
                              <div className="text-sm font-bold text-slate-900 font-mono">
                                {t.periodAllocatedHours.toFixed(1)}h
                              </div>
                              <div className="text-[11px] font-semibold text-[#0F766E]">
                                {t.utilizationContributionPct.toFixed(1)}% load
                              </div>
                            </div>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Pending Approval Self-Tasks (not yet counted in utilization) */}
              {activeData.pendingTasks.length > 0 && (
                <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/50 p-3.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                    <Clock className="h-3.5 w-3.5" />
                    Pending Manager Approval ({activeData.pendingTasks.length})
                  </div>
                  <p className="text-[11px] text-amber-800">
                    Self-created tasks below are excluded from official
                    utilization until approved by a manager.
                  </p>
                  <div className="space-y-1.5">
                    {activeData.pendingTasks.map((pt) => (
                      <Link
                        key={pt.id}
                        href={`/tasks/${pt.id}`}
                        className="flex items-center justify-between rounded border border-amber-200 bg-white px-2.5 py-1.5 text-xs hover:border-amber-400"
                      >
                        <span className="truncate font-medium text-slate-800">
                          <span className="font-mono text-[#0F766E] mr-1.5">
                            {pt.code}
                          </span>
                          {pt.title}
                        </span>
                        <span className="font-mono text-slate-600 shrink-0 ml-2">
                          {pt.estimatedHours}h
                        </span>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
