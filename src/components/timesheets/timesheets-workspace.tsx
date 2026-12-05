"use client";

import React, { useMemo, useState } from "react";
import type { SystemRole, TimesheetStatus } from "@prisma/client";
import {
  AlertCircle,
  CalendarRange,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock4,
  FileEdit,
  Send,
  X,
} from "lucide-react";
import { isAcademicHead, isManagerialRole } from "@/lib/permissions";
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

export interface SerializedTimesheet {
  id: string;
  userId: string;
  taskId: string;
  workDate: string;
  hoursLogged: number;
  notes: string | null;
  status: TimesheetStatus;
  submittedAt: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  user: {
    id: string;
    employeeCode: string;
    name: string;
    systemRole: SystemRole;
    primaryCentre: { name: string } | null;
  };
  task: {
    id: string;
    code: string;
    title: string;
    status: string;
    orgUnit: { id: string; name: string; code: string };
  };
  reviewedBy: {
    id: string;
    employeeCode: string;
    name: string;
  } | null;
}

export interface LoggableTaskOption {
  id: string;
  code: string;
  title: string;
  orgUnitName: string;
}

export interface MyWeekSummary {
  draftHours: number;
  submittedHours: number;
  approvedHours: number;
  rejectedHours: number;
  totalLoggedHours: number;
  availableHours: number;
  actualUtilizationPct: number;
}

interface TimesheetsWorkspaceProps {
  currentUserId: string;
  currentUserRole: SystemRole;
  initialTab?: string;
  defaultRange: { startDate: string; endDate: string };
  initialRange: { startDate: string; endDate: string };
  initialWeekEntries: SerializedTimesheet[];
  initialPendingApprovals: SerializedTimesheet[];
  initialMySummary: MyWeekSummary;
  loggableTasks: LoggableTaskOption[];
}

const STATUS_BADGE: Record<TimesheetStatus, string> = {
  DRAFT: "bg-slate-100 text-slate-700 border-slate-200",
  SUBMITTED: "bg-amber-50 text-amber-800 border-amber-200",
  APPROVED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  REJECTED: "bg-rose-50 text-rose-700 border-rose-200",
};

function addDaysIso(iso: string, delta: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

function getMondayIso(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay();
  const isoDay = day === 0 ? 7 : day;
  return addDaysIso(iso, -(isoDay - 1));
}

function enumerateWeekDays(startIso: string): Array<{ iso: string; label: string }> {
  return [0, 1, 2, 3, 4].map((offset) => {
    const iso = addDaysIso(startIso, offset);
    const [y, m, d] = iso.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const weekday = dt.toLocaleDateString("en-US", {
      weekday: "short",
      timeZone: "UTC",
    });
    return { iso, label: `${weekday} ${iso.slice(5)}` };
  });
}

function serializeEntry(
  raw: SerializedTimesheet & { workDate: string }
): SerializedTimesheet {
  return {
    ...raw,
    workDate: String(raw.workDate).slice(0, 10),
    submittedAt: raw.submittedAt ? String(raw.submittedAt) : null,
    reviewedAt: raw.reviewedAt ? String(raw.reviewedAt) : null,
  };
}

export function TimesheetsWorkspaceClient({
  currentUserId,
  currentUserRole,
  initialTab,
  defaultRange,
  initialRange,
  initialWeekEntries,
  initialPendingApprovals,
  initialMySummary,
  loggableTasks,
}: TimesheetsWorkspaceProps) {
  const canReview = isManagerialRole(currentUserRole);

  const [activeTab, setActiveTab] = useState<string>(
    initialTab === "approvals" && canReview ? "approvals" : "mine"
  );
  const [range, setRange] = useState(initialRange);
  const [weekEntries, setWeekEntries] =
    useState<SerializedTimesheet[]>(initialWeekEntries);
  const [pendingApprovals, setPendingApprovals] = useState<
    SerializedTimesheet[]
  >(initialPendingApprovals);
  const [mySummary, setMySummary] = useState<MyWeekSummary>(initialMySummary);
  const [loadingWeek, setLoadingWeek] = useState(false);

  // Quick Log Form state
  const [selectedTaskId, setSelectedTaskId] = useState(
    loggableTasks[0]?.id ?? ""
  );
  const [workDate, setWorkDate] = useState(initialRange.startDate);
  const [hoursLogged, setHoursLogged] = useState<number>(4);
  const [notes, setNotes] = useState("");
  const [submittingForm, setSubmittingForm] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [submittingAll, setSubmittingAll] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);

  // Per-row rejection state in Approval Queue
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectionReasons, setRejectionReasons] = useState<
    Record<string, string>
  >({});

  // Inline cell edit hours for DRAFT / REJECTED entries
  const [cellHours, setCellHours] = useState<Record<string, string>>({});

  const weekDays = useMemo(
    () => enumerateWeekDays(range.startDate),
    [range.startDate]
  );

  const myEntries = useMemo(
    () => weekEntries.filter((e) => e.userId === currentUserId),
    [weekEntries, currentUserId]
  );

  // Group my entries by task for the weekly grid
  const taskRows = useMemo(() => {
    const map = new Map<
      string,
      {
        taskId: string;
        code: string;
        title: string;
        orgUnitName: string;
        byDate: Record<string, SerializedTimesheet>;
        totalHours: number;
      }
    >();

    for (const entry of myEntries) {
      let row = map.get(entry.taskId);
      if (!row) {
        row = {
          taskId: entry.taskId,
          code: entry.task.code,
          title: entry.task.title,
          orgUnitName: entry.task.orgUnit.name,
          byDate: {},
          totalHours: 0,
        };
        map.set(entry.taskId, row);
      }
      row.byDate[entry.workDate] = entry;
      row.totalHours += entry.hoursLogged;
    }

    return Array.from(map.values()).sort((a, b) =>
      a.code.localeCompare(b.code)
    );
  }, [myEntries]);

  const submittableEntries = useMemo(
    () =>
      myEntries.filter(
        (e) => e.status === "DRAFT" || e.status === "REJECTED"
      ),
    [myEntries]
  );

  const visiblePendingApprovals = useMemo(
    () =>
      pendingApprovals.filter(
        (e) =>
          e.status === "SUBMITTED" &&
          (isAcademicHead(currentUserRole) || e.userId !== currentUserId)
      ),
    [pendingApprovals, currentUserRole, currentUserId]
  );

  async function refreshData(targetWeekStart = range.startDate) {
    setLoadingWeek(true);
    try {
      const weekPromise = fetch(
        `/api/timesheets?weekStart=${encodeURIComponent(targetWeekStart)}`,
        { cache: "no-store" }
      );
      const approvalsPromise = canReview
        ? fetch(`/api/timesheets?status=SUBMITTED&allDates=true`, {
            cache: "no-store",
          })
        : Promise.resolve(null);

      const [weekRes, approvalsRes] = await Promise.all([
        weekPromise,
        approvalsPromise,
      ]);

      if (weekRes.ok) {
        const data = await weekRes.json();
        setRange(data.range);
        setWeekEntries(data.timesheets.map(serializeEntry));
        setMySummary(data.mySummary);
        if (
          workDate < data.range.startDate ||
          workDate > data.range.endDate
        ) {
          setWorkDate(data.range.startDate);
        }
      }

      if (approvalsRes && approvalsRes.ok) {
        const appData = await approvalsRes.json();
        setPendingApprovals(appData.timesheets.map(serializeEntry));
      }
    } finally {
      setLoadingWeek(false);
    }
  }

  async function handleLogTime(submitImmediately: boolean) {
    if (!selectedTaskId) return;
    setFeedback(null);
    setSubmittingForm(true);
    try {
      const res = await fetch("/api/timesheets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          taskId: selectedTaskId,
          workDate,
          hoursLogged: Number(hoursLogged),
          notes: notes.trim() || null,
          status: submitImmediately ? "SUBMITTED" : "DRAFT",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          kind: "error",
          message: data.error ?? "Failed to save timesheet entry",
        });
        return;
      }
      setNotes("");
      setFeedback({
        kind: "success",
        message: submitImmediately
          ? "Timesheet entry logged and submitted for approval."
          : "Timesheet entry saved as DRAFT.",
      });
      await refreshData(getMondayIso(workDate));
    } catch {
      setFeedback({
        kind: "error",
        message: "Network error saving timesheet entry",
      });
    } finally {
      setSubmittingForm(false);
    }
  }

  async function handleOwnerPatch(
    entry: SerializedTimesheet,
    action: "SAVE_DRAFT" | "SUBMIT"
  ) {
    setBusyId(entry.id);
    setFeedback(null);
    try {
      const editedHoursStr = cellHours[entry.id];
      const nextHours =
        editedHoursStr !== undefined ? Number(editedHoursStr) : entry.hoursLogged;

      const res = await fetch(`/api/timesheets/${entry.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          hoursLogged: nextHours,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          kind: "error",
          message: data.error ?? "Failed to update entry",
        });
        return;
      }
      setFeedback({
        kind: "success",
        message:
          action === "SUBMIT"
            ? `Submitted ${entry.task.code} (${entry.workDate}) for approval.`
            : `Updated draft for ${entry.task.code} (${entry.workDate}).`,
      });
      await refreshData();
    } finally {
      setBusyId(null);
    }
  }

  async function handleSubmitAllWeekDrafts() {
    if (submittableEntries.length === 0) return;
    setSubmittingAll(true);
    setFeedback(null);
    try {
      for (const entry of submittableEntries) {
        const res = await fetch(`/api/timesheets/${entry.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "SUBMIT" }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          setFeedback({
            kind: "error",
            message: err.error ?? "Failed submitting some entries",
          });
          await refreshData();
          return;
        }
      }
      setFeedback({
        kind: "success",
        message: `Submitted ${submittableEntries.length} timesheet entr${
          submittableEntries.length === 1 ? "y" : "ies"
        } for review.`,
      });
      await refreshData();
    } finally {
      setSubmittingAll(false);
    }
  }

  async function handleReviewerAction(
    entry: SerializedTimesheet,
    action: "APPROVE" | "REJECT"
  ) {
    setBusyId(entry.id);
    setFeedback(null);
    try {
      const reason = rejectionReasons[entry.id] ?? "";
      const res = await fetch(`/api/timesheets/${entry.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          ...(action === "REJECT" ? { rejectionReason: reason } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          kind: "error",
          message: data.error ?? "Failed to review timesheet",
        });
        return;
      }
      setRejectingId(null);
      setFeedback({
        kind: "success",
        message:
          action === "APPROVE"
            ? `Approved ${entry.hoursLogged}h for ${entry.user.name} (${entry.task.code}). Actual utilization updated.`
            : `Rejected ${entry.user.name}'s ${entry.task.code} entry with feedback.`,
      });
      await refreshData();
    } finally {
      setBusyId(null);
    }
  }

  const isCurrentWeek = range.startDate === defaultRange.startDate;

  return (
    <div className="space-y-6">
      {/* Header & Week Selector */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Timesheets &amp; Approvals
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Log daily effort against tasks, submit for review, and track
            approved actual utilization
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-1 shadow-xs">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={loadingWeek}
              onClick={() => refreshData(addDaysIso(range.startDate, -7))}
              className="h-7 px-2 text-xs"
            >
              <ChevronLeft className="h-3.5 w-3.5 mr-1" />
              Prev Week
            </Button>
            <div className="flex items-center gap-1.5 px-3 text-xs font-semibold text-slate-800">
              <CalendarRange className="h-3.5 w-3.5 text-[#0F766E]" />
              <span data-testid="timesheets-week-range">
                {range.startDate} to {range.endDate}
              </span>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={loadingWeek}
              onClick={() => refreshData(addDaysIso(range.startDate, 7))}
              className="h-7 px-2 text-xs"
            >
              Next Week
              <ChevronRight className="h-3.5 w-3.5 ml-1" />
            </Button>
          </div>

          <input
            type="date"
            aria-label="Jump to week containing date"
            value={range.startDate}
            onChange={(e) => {
              if (e.target.value) refreshData(getMondayIso(e.target.value));
            }}
            className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          />

          {!isCurrentWeek && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loadingWeek}
              onClick={() => refreshData(defaultRange.startDate)}
              className="h-9 text-xs"
            >
              Current Week
            </Button>
          )}
        </div>
      </div>

      {/* Summary Metrics Strip */}
      <section
        aria-label="Timesheet Summary Metrics"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Card className="border-slate-200 shadow-xs">
          <CardHeader className="pb-1 flex flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-slate-500">
              Draft Hours
            </CardTitle>
            <FileEdit className="h-4 w-4 text-slate-500" />
          </CardHeader>
          <CardContent>
            <div
              data-testid="ts-draft-hours"
              className="text-2xl font-bold text-slate-900"
            >
              {mySummary.draftHours.toFixed(1)}h
            </div>
            <p className="text-[11px] text-slate-500">
              Unsubmitted this week
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-xs">
          <CardHeader className="pb-1 flex flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-slate-500">
              Submitted Hours
            </CardTitle>
            <Send className="h-4 w-4 text-amber-600" />
          </CardHeader>
          <CardContent>
            <div
              data-testid="ts-submitted-hours"
              className="text-2xl font-bold text-amber-700"
            >
              {mySummary.submittedHours.toFixed(1)}h
            </div>
            <p className="text-[11px] text-slate-500">Awaiting review</p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-xs">
          <CardHeader className="pb-1 flex flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-slate-500">
              Approved Hours
            </CardTitle>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </CardHeader>
          <CardContent>
            <div
              data-testid="ts-approved-hours"
              className="text-2xl font-bold text-emerald-700"
            >
              {mySummary.approvedHours.toFixed(1)}h
            </div>
            <p className="text-[11px] text-slate-500">
              Counts toward actual utilization
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-xs">
          <CardHeader className="pb-1 flex flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-slate-500">
              Actual Utilization
            </CardTitle>
            <Clock4 className="h-4 w-4 text-[#0F766E]" />
          </CardHeader>
          <CardContent>
            <div className="flex items-baseline gap-2">
              <div
                data-testid="ts-actual-util"
                className={`text-2xl font-bold ${
                  mySummary.actualUtilizationPct > 100
                    ? "text-rose-700"
                    : "text-[#0F766E]"
                }`}
              >
                {mySummary.actualUtilizationPct.toFixed(1)}%
              </div>
              {mySummary.actualUtilizationPct > 100 && (
                <Badge variant="destructive" className="text-[10px] px-1.5 h-5">
                  Overloaded
                </Badge>
              )}
            </div>
            <p className="text-[11px] text-slate-500">
              of {mySummary.availableHours.toFixed(1)}h available
            </p>
          </CardContent>
        </Card>
      </section>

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

      <Tabs
        value={activeTab}
        onValueChange={setActiveTab}
        className="space-y-5"
      >
        <TabsList className="bg-slate-100 p-1">
          <TabsTrigger value="mine" className="px-4 text-xs font-medium">
            My Timesheets ({myEntries.length})
          </TabsTrigger>
          {canReview && (
            <TabsTrigger value="approvals" className="px-4 text-xs font-medium">
              Approval Queue ({visiblePendingApprovals.length})
            </TabsTrigger>
          )}
        </TabsList>

        {/* TAB 1: MY TIMESHEETS */}
        <TabsContent value="mine" className="space-y-6">
          {/* Quick Log Form */}
          <Card className="border-slate-200 shadow-xs">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold text-slate-900">
                Log Daily Hours
              </CardTitle>
              <CardDescription className="text-xs">
                Save as DRAFT to refine later, or Log &amp; Submit directly for
                approval
              </CardDescription>
            </CardHeader>
            <CardContent>
              {loggableTasks.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No accessible tasks available to log hours against.
                </p>
              ) : (
                <div className="grid gap-3 md:grid-cols-12 items-end">
                  <div className="md:col-span-4">
                    <label
                      htmlFor="ts-task-select"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Task
                    </label>
                    <select
                      id="ts-task-select"
                      value={selectedTaskId}
                      onChange={(e) => setSelectedTaskId(e.target.value)}
                      className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    >
                      {loggableTasks.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.code} — {t.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-2">
                    <label
                      htmlFor="ts-work-date"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Work Date
                    </label>
                    <input
                      id="ts-work-date"
                      type="date"
                      value={workDate}
                      onChange={(e) => setWorkDate(e.target.value)}
                      className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs"
                    />
                  </div>

                  <div className="md:col-span-1">
                    <label
                      htmlFor="ts-hours"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Hours
                    </label>
                    <input
                      id="ts-hours"
                      type="number"
                      min={0.25}
                      max={24}
                      step={0.25}
                      value={hoursLogged}
                      onChange={(e) => setHoursLogged(Number(e.target.value))}
                      className="w-full rounded-md border border-slate-200 px-2 py-1.5 text-xs"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label
                      htmlFor="ts-notes"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Notes
                    </label>
                    <input
                      id="ts-notes"
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Work summary"
                      className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs"
                    />
                  </div>

                  <div className="md:col-span-3 flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={submittingForm}
                      onClick={() => handleLogTime(false)}
                      className="flex-1 h-8 text-xs"
                    >
                      Save Draft
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={submittingForm}
                      onClick={() => handleLogTime(true)}
                      className="flex-1 h-8 bg-[#0F766E] hover:bg-[#115E59] text-white text-xs"
                    >
                      Log &amp; Submit
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Weekly Grid */}
          <Card className="border-slate-200 shadow-xs">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-sm font-semibold text-slate-900">
                    Weekly Timesheet Grid ({range.startDate} → {range.endDate})
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Edit DRAFT or REJECTED hours inline and submit for manager
                    review
                  </CardDescription>
                </div>
                {submittableEntries.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={submittingAll}
                    onClick={handleSubmitAllWeekDrafts}
                    className="h-8 bg-[#0F766E] hover:bg-[#115E59] text-white text-xs gap-1.5"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {submittingAll
                      ? "Submitting..."
                      : `Submit Week Drafts (${submittableEntries.length})`}
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {taskRows.length === 0 ? (
                <div className="py-8 text-center text-sm text-slate-500">
                  No hours logged for this week yet. Use the form above to log
                  time.
                </div>
              ) : (
                <div className="rounded-lg border border-slate-200 overflow-x-auto">
                  <Table>
                    <TableHeader className="bg-slate-50/80">
                      <TableRow>
                        <TableHead className="min-w-[200px]">Task</TableHead>
                        {weekDays.map((day) => (
                          <TableHead
                            key={day.iso}
                            className="min-w-[130px] text-center font-mono text-xs"
                          >
                            {day.label}
                          </TableHead>
                        ))}
                        <TableHead className="text-right">Total</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {taskRows.map((row) => (
                        <TableRow key={row.taskId}>
                          <TableCell className="align-top">
                            <div className="font-mono text-xs font-semibold text-[#0F766E]">
                              {row.code}
                            </div>
                            <div className="text-xs font-medium text-slate-900 line-clamp-2">
                              {row.title}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {row.orgUnitName}
                            </div>
                          </TableCell>

                          {weekDays.map((day) => {
                            const entry = row.byDate[day.iso];
                            if (!entry) {
                              return (
                                <TableCell
                                  key={day.iso}
                                  className="text-center text-xs text-slate-300 align-middle"
                                >
                                  —
                                </TableCell>
                              );
                            }

                            const isEditable =
                              entry.status === "DRAFT" ||
                              entry.status === "REJECTED";
                            const displayHours =
                              cellHours[entry.id] ?? String(entry.hoursLogged);

                            return (
                              <TableCell
                                key={day.iso}
                                className="align-top p-2"
                              >
                                <div className="rounded-md border border-slate-200 bg-slate-50/60 p-2 space-y-1.5">
                                  <div className="flex items-center justify-between gap-1">
                                    {isEditable ? (
                                      <input
                                        type="number"
                                        min={0.25}
                                        max={24}
                                        step={0.25}
                                        aria-label={`Hours for ${row.code} on ${day.iso}`}
                                        value={displayHours}
                                        onChange={(e) =>
                                          setCellHours((prev) => ({
                                            ...prev,
                                            [entry.id]: e.target.value,
                                          }))
                                        }
                                        className="w-14 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-xs font-mono"
                                      />
                                    ) : (
                                      <span className="font-mono text-xs font-bold text-slate-900">
                                        {entry.hoursLogged}h
                                      </span>
                                    )}
                                    <Badge
                                      variant="outline"
                                      className={`text-[9px] px-1 py-0 h-4 font-semibold ${STATUS_BADGE[entry.status]}`}
                                    >
                                      {entry.status}
                                    </Badge>
                                  </div>

                                  {entry.status === "REJECTED" &&
                                    entry.rejectionReason && (
                                      <div className="rounded bg-rose-50 border border-rose-200 px-1.5 py-1 text-[10px] text-rose-700 leading-tight flex items-start gap-1">
                                        <AlertCircle className="h-3 w-3 shrink-0 mt-0.5" />
                                        <span>{entry.rejectionReason}</span>
                                      </div>
                                    )}

                                  {isEditable && (
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={busyId === entry.id}
                                        onClick={() =>
                                          handleOwnerPatch(entry, "SAVE_DRAFT")
                                        }
                                        className="flex-1 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-slate-100"
                                      >
                                        Save
                                      </button>
                                      <button
                                        type="button"
                                        disabled={busyId === entry.id}
                                        onClick={() =>
                                          handleOwnerPatch(entry, "SUBMIT")
                                        }
                                        className="flex-1 rounded bg-[#0F766E] px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-[#115E59]"
                                      >
                                        Submit
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </TableCell>
                            );
                          })}

                          <TableCell className="text-right font-mono text-xs font-bold text-slate-900 align-middle">
                            {row.totalHours.toFixed(2).replace(/\.00$/, "")}h
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Daily Entries Detail List */}
          {myEntries.length > 0 && (
            <Card className="border-slate-200 shadow-xs">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold text-slate-900">
                  Daily Entries Log
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="rounded-lg border border-slate-200 overflow-x-auto">
                  <Table>
                    <TableHeader className="bg-slate-50/80">
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Task</TableHead>
                        <TableHead>Hours</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Notes / Reviewer Feedback</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {myEntries.map((e) => (
                        <TableRow key={e.id}>
                          <TableCell className="font-mono text-xs text-slate-700">
                            {e.workDate}
                          </TableCell>
                          <TableCell className="text-xs">
                            <span className="font-mono font-semibold text-[#0F766E] mr-1.5">
                              {e.task.code}
                            </span>
                            <span className="text-slate-800">{e.task.title}</span>
                          </TableCell>
                          <TableCell className="font-mono text-xs font-semibold">
                            {e.hoursLogged}h
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant="outline"
                              className={`text-[10px] font-semibold ${STATUS_BADGE[e.status]}`}
                            >
                              {e.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs text-slate-600">
                            <div>{e.notes ?? "—"}</div>
                            {e.status === "REJECTED" && e.rejectionReason && (
                              <div className="mt-1 text-rose-700 font-medium">
                                Rejected: {e.rejectionReason}
                              </div>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* TAB 2: APPROVAL QUEUE */}
        {canReview && (
          <TabsContent value="approvals" className="space-y-4">
            <Card
              data-testid="timesheet-approval-queue"
              className="border-slate-200 shadow-xs"
            >
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="text-sm font-semibold text-slate-900">
                      Team Timesheet Approval Queue
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Review SUBMITTED entries in your scope. Approved entries
                      immediately update Actual Logged Hours.
                    </CardDescription>
                  </div>
                  <Badge className="bg-amber-100 text-amber-800 border border-amber-200 hover:bg-amber-100">
                    {visiblePendingApprovals.length} Pending
                  </Badge>
                </div>
              </CardHeader>
              <CardContent>
                {visiblePendingApprovals.length === 0 ? (
                  <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    No pending timesheet submissions in your scope.
                  </div>
                ) : (
                  <div className="rounded-lg border border-slate-200 overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-slate-50/80">
                        <TableRow>
                          <TableHead>Employee</TableHead>
                          <TableHead>Date</TableHead>
                          <TableHead>Task</TableHead>
                          <TableHead className="text-right">Hours</TableHead>
                          <TableHead>Notes</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {visiblePendingApprovals.map((entry) => {
                          const isRejectOpen = rejectingId === entry.id;
                          return (
                            <TableRow key={entry.id}>
                              <TableCell>
                                <div className="text-xs font-medium text-slate-900">
                                  {entry.user.name}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {entry.user.employeeCode} ·{" "}
                                  {entry.user.primaryCentre?.name ?? "PW-IOI"}
                                </div>
                              </TableCell>
                              <TableCell className="font-mono text-xs text-slate-700">
                                {entry.workDate}
                              </TableCell>
                              <TableCell className="text-xs">
                                <span className="font-mono font-semibold text-[#0F766E] mr-1.5">
                                  {entry.task.code}
                                </span>
                                <span className="text-slate-800">
                                  {entry.task.title}
                                </span>
                              </TableCell>
                              <TableCell className="text-right font-mono text-xs font-bold text-slate-900">
                                {entry.hoursLogged}h
                              </TableCell>
                              <TableCell className="text-xs text-slate-500 max-w-[200px] truncate">
                                {entry.notes ?? "—"}
                              </TableCell>
                              <TableCell className="text-right">
                                {isRejectOpen ? (
                                  <div className="flex items-center justify-end gap-1.5">
                                    <input
                                      type="text"
                                      placeholder="Rejection reason..."
                                      aria-label={`Rejection reason for ${entry.user.name}`}
                                      value={rejectionReasons[entry.id] ?? ""}
                                      onChange={(e) =>
                                        setRejectionReasons((prev) => ({
                                          ...prev,
                                          [entry.id]: e.target.value,
                                        }))
                                      }
                                      className="w-44 rounded border border-rose-300 px-2 py-1 text-xs focus:outline-none"
                                    />
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="destructive"
                                      disabled={busyId === entry.id}
                                      onClick={() =>
                                        handleReviewerAction(entry, "REJECT")
                                      }
                                      className="h-7 px-2.5 text-xs"
                                    >
                                      Confirm Reject
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => setRejectingId(null)}
                                      className="h-7 px-2 text-xs"
                                    >
                                      Cancel
                                    </Button>
                                  </div>
                                ) : (
                                  <div className="inline-flex items-center gap-1.5">
                                    <Button
                                      type="button"
                                      size="sm"
                                      disabled={busyId === entry.id}
                                      onClick={() =>
                                        handleReviewerAction(entry, "APPROVE")
                                      }
                                      className="h-7 px-2.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
                                    >
                                      <Check className="h-3.5 w-3.5" />
                                      Approve
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      disabled={busyId === entry.id}
                                      onClick={() => setRejectingId(entry.id)}
                                      className="h-7 px-2.5 text-xs text-rose-700 border-rose-200 hover:bg-rose-50 gap-1"
                                    >
                                      <X className="h-3.5 w-3.5" />
                                      Reject
                                    </Button>
                                  </div>
                                )}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
