"use client";

import React, { useCallback, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AlertSeverity, AlertType, SystemRole } from "@prisma/client";
import {
  AlertTriangle,
  BellRing,
  Check,
  CheckCheck,
  CheckCircle2,
  Radar,
} from "lucide-react";
import { isManagerialRole } from "@/lib/permissions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export interface SerializedAlert {
  id: string;
  type: AlertType;
  severity: AlertSeverity;
  title: string;
  message: string;
  justification?: string | null;
  isRead: boolean;
  isResolved: boolean;
  resolvedAt: string | null;
  createdAt: string;
  targetUser: {
    id: string;
    employeeCode: string;
    name: string;
    systemRole: SystemRole;
  };
  affectedUser: {
    id: string;
    employeeCode: string;
    name: string;
    systemRole: SystemRole;
  } | null;
  actor?: {
    id: string;
    employeeCode: string;
    name: string;
    systemRole: SystemRole;
  } | null;
  escalatedToUser?: {
    id: string;
    employeeCode: string;
    name: string;
    systemRole: SystemRole;
  } | null;
  task: {
    id: string;
    code: string;
    title: string;
    status: string;
    dueDate: string;
  } | null;
}

interface AlertsWorkspaceProps {
  currentUserRole: SystemRole;
  initialAlerts: SerializedAlert[];
  initialUnreadCount: number;
  initialUnresolvedCount: number;
}

const SEVERITY_BADGE: Record<AlertSeverity, string> = {
  CRITICAL: "bg-rose-100 text-rose-800 border-rose-200",
  WARNING: "bg-amber-50 text-amber-800 border-amber-200",
  INFO: "bg-sky-50 text-sky-700 border-sky-200",
};

export function AlertsWorkspaceClient({
  currentUserRole,
  initialAlerts,
  initialUnreadCount,
  initialUnresolvedCount,
}: AlertsWorkspaceProps) {
  const router = useRouter();
  const [alerts, setAlerts] = useState<SerializedAlert[]>(initialAlerts);
  const [unreadCount, setUnreadCount] = useState(initialUnreadCount);
  const [unresolvedCount, setUnresolvedCount] = useState(initialUnresolvedCount);

  const [statusFilter, setStatusFilter] = useState<"open" | "resolved" | "all">(
    "open"
  );
  const [typeFilter, setTypeFilter] = useState<string>("ALL");
  const [severityFilter, setSeverityFilter] = useState<string>("ALL");
  const [scanning, setScanning] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);

  const canEvaluate = isManagerialRole(currentUserRole);

  const refreshAlerts = useCallback(
    async (nextStatus = statusFilter, nextType = typeFilter, nextSeverity = severityFilter) => {
      const params = new URLSearchParams();
      if (nextStatus === "open") params.set("isResolved", "false");
      if (nextStatus === "resolved") params.set("isResolved", "true");
      if (nextType !== "ALL") params.set("type", nextType);
      if (nextSeverity !== "ALL") params.set("severity", nextSeverity);

      const res = await fetch(`/api/alerts?${params.toString()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        setAlerts(data.alerts);
        setUnreadCount(data.unreadCount);
        setUnresolvedCount(data.unresolvedCount);
        window.dispatchEvent(
          new CustomEvent("kamkaz:alerts-updated", {
            detail: {
              unreadCount: data.unreadCount,
              level2EscalationCount: data.level2EscalationCount,
            },
          })
        );
      }
      router.refresh();
    },
    [statusFilter, typeFilter, severityFilter, router]
  );

  async function handleRunScan() {
    setScanning(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/alerts/evaluate", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          kind: "error",
          message: data.error ?? "Failed to run alert scan",
        });
        return;
      }
      setFeedback({
        kind: "success",
        message: `Alert scan complete: ${data.createdCount} new alert${
          data.createdCount === 1 ? "" : "s"
        } created (${data.totalActiveCount} total unresolved).`,
      });
      await refreshAlerts();
    } catch {
      setFeedback({
        kind: "error",
        message: "Network error running alert scan",
      });
    } finally {
      setScanning(false);
    }
  }

  async function handleUpdateAlert(
    alertId: string,
    payload: { isRead?: boolean; isResolved?: boolean }
  ) {
    setBusyId(alertId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/alerts/${alertId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          kind: "error",
          message: data.error ?? "Failed to update alert",
        });
        return;
      }
      await refreshAlerts();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Overload &amp; Deadline Alerts
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Automated capacity overload, overdue task, and 48-hour deadline risk
            triage
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-xs px-2.5 py-1 bg-white">
            <span data-testid="alerts-unread-badge">{unreadCount} Unread</span> ·{" "}
            <span>{unresolvedCount} Open</span>
          </Badge>

          {canEvaluate && (
            <Button
              type="button"
              size="sm"
              disabled={scanning}
              onClick={handleRunScan}
              className="h-9 bg-[#0F766E] hover:bg-[#115E59] text-white text-xs gap-1.5"
            >
              <Radar className="h-4 w-4" />
              {scanning ? "Scanning..." : "Run Alert Scan"}
            </Button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-lg border px-4 py-2.5 text-xs font-medium ${
            feedback.kind === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-700"
          }`}
        >
          {feedback.message}
        </div>
      )}

      {/* Filter Bar */}
      <Card className="border-slate-200 shadow-xs">
        <CardContent className="pt-4">
          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="Filter Alert Status"
              value={statusFilter}
              onChange={(e) => {
                const next = e.target.value as "open" | "resolved" | "all";
                setStatusFilter(next);
                refreshAlerts(next, typeFilter, severityFilter);
              }}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
            >
              <option value="open">Open / Unresolved</option>
              <option value="resolved">Resolved</option>
              <option value="all">All Alerts</option>
            </select>

            <select
              aria-label="Filter Alert Type"
              value={typeFilter}
              onChange={(e) => {
                const next = e.target.value;
                setTypeFilter(next);
                refreshAlerts(statusFilter, next, severityFilter);
              }}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
            >
              <option value="ALL">All Types</option>
              <option value="EXTERNAL_TASK_APPROVAL">
                EXTERNAL_TASK_APPROVAL
              </option>
              <option value="LEVEL_2_ESCALATION">LEVEL_2_ESCALATION</option>
              <option value="OVERLOAD">OVERLOAD</option>
              <option value="TASK_OVERDUE">TASK_OVERDUE</option>
              <option value="DEADLINE_RISK">DEADLINE_RISK</option>
              <option value="TIMESHEET_PENDING">TIMESHEET_PENDING</option>
              <option value="LEAVE_CONFLICT">LEAVE_CONFLICT</option>
            </select>

            <select
              aria-label="Filter Alert Severity"
              value={severityFilter}
              onChange={(e) => {
                const next = e.target.value;
                setSeverityFilter(next);
                refreshAlerts(statusFilter, typeFilter, next);
              }}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
            >
              <option value="ALL">All Severities</option>
              <option value="CRITICAL">CRITICAL</option>
              <option value="WARNING">WARNING</option>
              <option value="INFO">INFO</option>
            </select>
          </div>
        </CardContent>
      </Card>

      {/* Alert List */}
      <Card className="border-slate-200 shadow-xs">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold text-slate-900">
            Alerts ({alerts.length})
          </CardTitle>
          <CardDescription className="text-xs">
            Mark alerts read or resolve them once capacity or deadlines are
            mitigated
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {alerts.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500">
              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              No alerts match the selected filters.
            </div>
          ) : (
            alerts.map((alert) => (
              <div
                key={alert.id}
                data-testid={`alert-row-${alert.id}`}
                className={`rounded-lg border p-3.5 transition-colors ${
                  alert.isResolved
                    ? "border-slate-200 bg-slate-50/70 opacity-75"
                    : !alert.isRead
                      ? "border-teal-200 bg-teal-50/35"
                      : "border-slate-200 bg-white"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {!alert.isRead && !alert.isResolved && (
                        <span className="h-2 w-2 rounded-full bg-[#0F766E]" />
                      )}
                      <Badge
                        variant="outline"
                        className={`text-[10px] font-semibold ${SEVERITY_BADGE[alert.severity]}`}
                      >
                        <AlertTriangle className="h-3 w-3 mr-1" />
                        {alert.severity}
                      </Badge>
                      <Badge
                        variant="secondary"
                        className={`text-[10px] ${
                          alert.type === "LEVEL_2_ESCALATION"
                            ? "bg-rose-600 text-white hover:bg-rose-600 font-semibold"
                            : alert.type === "EXTERNAL_TASK_APPROVAL"
                              ? "bg-amber-100 text-amber-900 border border-amber-300 font-semibold"
                              : ""
                        }`}
                      >
                        {alert.type === "LEVEL_2_ESCALATION"
                          ? "Level-2 Escalation"
                          : alert.type === "EXTERNAL_TASK_APPROVAL"
                            ? "Assignment Approval"
                            : alert.type}
                      </Badge>
                      {alert.isResolved && (
                        <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-50 text-[10px]">
                          Resolved
                        </Badge>
                      )}
                      {alert.isRead && !alert.isResolved && (
                        <Badge
                          variant="outline"
                          className="text-[10px] text-slate-500"
                        >
                          Read
                        </Badge>
                      )}
                    </div>

                    <div className="text-sm font-semibold text-slate-900">
                      {alert.title}
                    </div>
                    <p className="text-xs text-slate-600">{alert.message}</p>
                    {alert.justification && (
                      <div className="rounded border border-rose-200 bg-rose-50/70 px-2.5 py-1.5 text-xs text-rose-900">
                        <span className="font-semibold">Justification: </span>
                        {alert.justification}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-slate-500">
                      {alert.actor && (
                        <span>
                          Triggered by:{" "}
                          <span className="font-medium text-slate-700">
                            {alert.actor.name}
                          </span>
                        </span>
                      )}
                      <span>
                        Recipient:{" "}
                        <span className="font-medium text-slate-700">
                          {alert.targetUser.name}
                        </span>
                      </span>
                      {alert.affectedUser && (
                        <span>
                          Affected:{" "}
                          <span className="font-medium text-slate-700">
                            {alert.affectedUser.name} (
                            {alert.affectedUser.employeeCode})
                          </span>
                        </span>
                      )}
                      {alert.task && (
                        <>
                          <Link
                            href={`/tasks/${alert.task.id}`}
                            className="font-mono font-medium text-[#0F766E] hover:underline"
                          >
                            {alert.task.code}
                          </Link>
                          {alert.type === "EXTERNAL_TASK_APPROVAL" && (
                            <Link
                              href="/tasks?tab=approvals"
                              className="text-amber-800 hover:underline font-semibold"
                            >
                              Review in Task Approvals →
                            </Link>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {!alert.isResolved && (
                    <div className="flex items-center gap-2 shrink-0">
                      {!alert.isRead && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busyId === alert.id}
                          onClick={() =>
                            handleUpdateAlert(alert.id, { isRead: true })
                          }
                          className="h-7 px-2.5 text-xs gap-1"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Mark Read
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        disabled={busyId === alert.id}
                        onClick={() =>
                          handleUpdateAlert(alert.id, { isResolved: true })
                        }
                        className="h-7 px-2.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                        Resolve
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {!canEvaluate && (
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <BellRing className="h-3.5 w-3.5" />
          Showing alerts assigned to or affecting your account.
        </div>
      )}
    </div>
  );
}
