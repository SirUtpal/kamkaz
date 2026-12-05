"use client";

import React, { useMemo, useState } from "react";
import type { LeaveStatus, LeaveType, SystemRole } from "@prisma/client";
import {
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock,
  Plus,
  Trash2,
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

export interface SerializedLeave {
  id: string;
  userId: string;
  type: LeaveType;
  startDate: string;
  endDate: string;
  hoursPerDay: number;
  reason: string | null;
  status: LeaveStatus;
  user: {
    id: string;
    employeeCode: string;
    name: string;
    systemRole: SystemRole;
    designation: string | null;
    primaryCentre: { name: string } | null;
  };
  approvedBy: {
    id: string;
    name: string;
    employeeCode: string;
  } | null;
}

export interface SerializedHoliday {
  id: string;
  name: string;
  date: string;
  isOptional: boolean;
  orgUnitId: string | null;
  orgUnit: {
    id: string;
    code: string;
    name: string;
  } | null;
}

export interface CentreOption {
  id: string;
  code: string;
  name: string;
}

interface LeavesWorkspaceProps {
  currentUserId: string;
  currentUserRole: SystemRole;
  defaultLeaveDate: string;
  initialLeaves: SerializedLeave[];
  initialHolidays: SerializedHoliday[];
  centres: CentreOption[];
}

const LEAVE_STATUS_BADGE: Record<LeaveStatus, string> = {
  APPROVED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  PENDING: "bg-amber-50 text-amber-700 border-amber-200",
  REJECTED: "bg-rose-50 text-rose-700 border-rose-200",
  CANCELLED: "bg-slate-100 text-slate-600 border-slate-200",
};

function formatDayLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString("en-US", {
    weekday: "short",
    timeZone: "UTC",
  });
}

export function LeavesWorkspaceClient({
  currentUserId,
  currentUserRole,
  defaultLeaveDate,
  initialLeaves,
  initialHolidays,
  centres,
}: LeavesWorkspaceProps) {
  const [leaves, setLeaves] = useState<SerializedLeave[]>(initialLeaves);
  const [holidays, setHolidays] = useState<SerializedHoliday[]>(initialHolidays);

  // Leave request form state
  const [leaveType, setLeaveType] = useState<LeaveType>("CASUAL");
  const [startDate, setStartDate] = useState(defaultLeaveDate);
  const [endDate, setEndDate] = useState(defaultLeaveDate);
  const [hoursPerDay, setHoursPerDay] = useState<4 | 8>(8);
  const [reason, setReason] = useState("");
  const [submittingLeave, setSubmittingLeave] = useState(false);
  const [leaveFeedback, setLeaveFeedback] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  // Holiday state
  const [centreFilter, setCentreFilter] = useState<string>("all");
  const [holidayName, setHolidayName] = useState("");
  const [holidayDate, setHolidayDate] = useState(defaultLeaveDate);
  const [holidayScope, setHolidayScope] = useState<string>("org-wide");
  const [holidayOptional, setHolidayOptional] = useState(false);
  const [addingHoliday, setAddingHoliday] = useState(false);
  const [holidayFeedback, setHolidayFeedback] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);

  const canApprove = isManagerialRole(currentUserRole);
  const isAdmin = isAcademicHead(currentUserRole);

  const pendingApprovals = useMemo(
    () => leaves.filter((l) => l.status === "PENDING"),
    [leaves]
  );

  const myLeaves = useMemo(
    () => leaves.filter((l) => l.userId === currentUserId),
    [leaves, currentUserId]
  );

  const filteredHolidays = useMemo(() => {
    if (centreFilter === "all") return holidays;
    if (centreFilter === "org-wide") {
      return holidays.filter((h) => h.orgUnitId === null);
    }
    return holidays.filter((h) => h.orgUnitId === centreFilter);
  }, [holidays, centreFilter]);

  async function refreshLeaves() {
    const res = await fetch("/api/leaves", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setLeaves(
        data.leaves.map((l: SerializedLeave & { startDate: string; endDate: string }) => ({
          ...l,
          startDate: String(l.startDate).slice(0, 10),
          endDate: String(l.endDate).slice(0, 10),
        }))
      );
    }
  }

  async function refreshHolidays() {
    const res = await fetch("/api/holidays", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setHolidays(
        data.holidays.map((h: SerializedHoliday & { date: string }) => ({
          ...h,
          date: String(h.date).slice(0, 10),
        }))
      );
    }
  }

  async function handleRequestLeave(e: React.FormEvent) {
    e.preventDefault();
    setLeaveFeedback(null);
    setSubmittingLeave(true);
    try {
      const res = await fetch("/api/leaves", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: leaveType,
          startDate,
          endDate,
          hoursPerDay,
          reason: reason.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLeaveFeedback({
          kind: "error",
          message: data.error ?? "Failed to submit leave request",
        });
        return;
      }
      setReason("");
      setLeaveFeedback({
        kind: "success",
        message: "Leave request submitted with PENDING status.",
      });
      await refreshLeaves();
    } catch {
      setLeaveFeedback({
        kind: "error",
        message: "Network error submitting leave request",
      });
    } finally {
      setSubmittingLeave(false);
    }
  }

  async function handleReviewLeave(
    leaveId: string,
    action: "APPROVE" | "REJECT"
  ) {
    setReviewingId(leaveId);
    setLeaveFeedback(null);
    try {
      const res = await fetch(`/api/leaves/${leaveId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLeaveFeedback({
          kind: "error",
          message: data.error ?? "Failed to update leave request",
        });
        return;
      }
      setLeaveFeedback({
        kind: "success",
        message: `Leave request ${
          action === "APPROVE" ? "approved" : "rejected"
        }. Capacity calculations updated.`,
      });
      await refreshLeaves();
    } finally {
      setReviewingId(null);
    }
  }

  async function handleAddHoliday(e: React.FormEvent) {
    e.preventDefault();
    setHolidayFeedback(null);
    setAddingHoliday(true);
    try {
      const res = await fetch("/api/holidays", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: holidayName,
          date: holidayDate,
          isOptional: holidayOptional,
          orgUnitId: holidayScope === "org-wide" ? null : holidayScope,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setHolidayFeedback({
          kind: "error",
          message: data.error ?? "Failed to add holiday",
        });
        return;
      }
      setHolidayName("");
      setHolidayOptional(false);
      setHolidayFeedback({
        kind: "success",
        message: "Holiday added to calendar.",
      });
      await refreshHolidays();
    } finally {
      setAddingHoliday(false);
    }
  }

  async function handleDeleteHoliday(holidayId: string) {
    setHolidayFeedback(null);
    const res = await fetch(`/api/holidays/${holidayId}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setHolidayFeedback({
        kind: "success",
        message: "Holiday removed.",
      });
      await refreshHolidays();
    } else {
      const data = await res.json().catch(() => ({}));
      setHolidayFeedback({
        kind: "error",
        message: data.error ?? "Failed to delete holiday",
      });
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">
          Leaves &amp; Holidays
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Approved leaves and matching centre holidays automatically reduce
          available weekly capacity
        </p>
      </div>

      <Tabs defaultValue="leaves" className="space-y-5">
        <TabsList className="bg-slate-100 p-1">
          <TabsTrigger value="leaves" className="px-4 text-xs font-medium">
            Leave Management
          </TabsTrigger>
          <TabsTrigger value="holidays" className="px-4 text-xs font-medium">
            Holiday Calendar ({holidays.length})
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: LEAVE MANAGEMENT */}
        <TabsContent value="leaves" className="space-y-6">
          {leaveFeedback && (
            <div
              role="status"
              className={`rounded-lg border px-4 py-2.5 text-xs font-medium ${
                leaveFeedback.kind === "success"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-rose-200 bg-rose-50 text-rose-700"
              }`}
            >
              {leaveFeedback.message}
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-12 items-start">
            {/* Request Leave Form */}
            <Card className="lg:col-span-5 border-slate-200 shadow-xs">
              <CardHeader className="pb-3">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F0FDFA] text-[#0F766E]">
                    <CalendarPlus className="h-4 w-4" />
                  </div>
                  <div>
                    <CardTitle className="text-sm font-semibold text-slate-900">
                      Request Leave
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Submit full-day (8h) or half-day (4h) time off
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleRequestLeave} className="space-y-3.5">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="leave-type"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Leave Type
                      </label>
                      <select
                        id="leave-type"
                        value={leaveType}
                        onChange={(e) => setLeaveType(e.target.value as LeaveType)}
                        className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm focus:border-[#0F766E] focus:outline-none"
                      >
                        <option value="CASUAL">Casual</option>
                        <option value="ANNUAL">Annual</option>
                        <option value="SICK">Sick</option>
                        <option value="UNPAID">Unpaid</option>
                        <option value="OTHER">Other</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="leave-duration"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Duration / Day
                      </label>
                      <select
                        id="leave-duration"
                        value={hoursPerDay}
                        onChange={(e) =>
                          setHoursPerDay(Number(e.target.value) as 4 | 8)
                        }
                        className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm focus:border-[#0F766E] focus:outline-none"
                      >
                        <option value={8}>Full Day (8h)</option>
                        <option value={4}>Half Day (4h)</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="leave-start"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Start Date
                      </label>
                      <input
                        id="leave-start"
                        type="date"
                        required
                        value={startDate}
                        onChange={(e) => {
                          setStartDate(e.target.value);
                          if (e.target.value > endDate) {
                            setEndDate(e.target.value);
                          }
                        }}
                        className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm focus:border-[#0F766E] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="leave-end"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        End Date
                      </label>
                      <input
                        id="leave-end"
                        type="date"
                        required
                        min={startDate}
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                        className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm focus:border-[#0F766E] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="leave-reason"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Reason
                    </label>
                    <input
                      id="leave-reason"
                      type="text"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="Brief context for your manager"
                      className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm focus:border-[#0F766E] focus:outline-none"
                    />
                  </div>

                  <Button
                    type="submit"
                    disabled={submittingLeave}
                    className="w-full bg-[#0F766E] hover:bg-[#115E59] text-white text-xs h-9"
                  >
                    {submittingLeave ? "Submitting..." : "Submit Leave Request"}
                  </Button>
                </form>
              </CardContent>
            </Card>

            {/* My Leave History */}
            <Card className="lg:col-span-7 border-slate-200 shadow-xs">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="text-sm font-semibold text-slate-900">
                      My Leave History
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Only APPROVED leaves reduce your available capacity
                    </CardDescription>
                  </div>
                  <Badge variant="outline" className="text-xs">
                    {myLeaves.length} Request{myLeaves.length === 1 ? "" : "s"}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent>
                {myLeaves.length === 0 ? (
                  <p className="text-sm text-slate-500 py-6 text-center">
                    You have no leave requests yet.
                  </p>
                ) : (
                  <div className="rounded-lg border border-slate-200 overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-slate-50/80">
                        <TableRow>
                          <TableHead>Type</TableHead>
                          <TableHead>Dates</TableHead>
                          <TableHead>Hours/Day</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>Reason</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {myLeaves.map((l) => (
                          <TableRow key={l.id}>
                            <TableCell className="text-xs font-medium text-slate-800">
                              {l.type}
                            </TableCell>
                            <TableCell className="font-mono text-xs text-slate-700">
                              {l.startDate === l.endDate
                                ? l.startDate
                                : `${l.startDate} → ${l.endDate}`}
                            </TableCell>
                            <TableCell className="text-xs text-slate-600">
                              {l.hoursPerDay}h
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant="outline"
                                className={`text-[11px] font-semibold ${LEAVE_STATUS_BADGE[l.status]}`}
                              >
                                {l.status}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-xs text-slate-500 max-w-[200px] truncate">
                              {l.reason ?? "—"}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Pending Approvals Queue (TEAM_LEAD, MANAGER, ADMIN) */}
          {canApprove && (
            <Card
              data-testid="pending-approvals-queue"
              className="border-slate-200 shadow-xs"
            >
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
                      <Clock className="h-4 w-4" />
                    </div>
                    <div>
                      <CardTitle className="text-sm font-semibold text-slate-900">
                        Pending Approvals Queue
                      </CardTitle>
                      <CardDescription className="text-xs">
                        Scoped leave requests awaiting review in your team or
                        centre
                      </CardDescription>
                    </div>
                  </div>
                  <Badge className="bg-amber-100 text-amber-800 border border-amber-200 hover:bg-amber-100">
                    {pendingApprovals.length} Pending
                  </Badge>
                </div>
              </CardHeader>
              <CardContent>
                {pendingApprovals.length === 0 ? (
                  <div className="flex items-center justify-center gap-2 py-6 text-sm text-slate-500">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    All scoped leave requests have been reviewed.
                  </div>
                ) : (
                  <div className="rounded-lg border border-slate-200 overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-slate-50/80">
                        <TableRow>
                          <TableHead>Employee</TableHead>
                          <TableHead>Type</TableHead>
                          <TableHead>Dates</TableHead>
                          <TableHead>Hours/Day</TableHead>
                          <TableHead>Reason</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {pendingApprovals.map((l) => (
                          <TableRow key={l.id}>
                            <TableCell>
                              <div className="text-xs font-medium text-slate-900">
                                {l.user.name}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {l.user.employeeCode} ·{" "}
                                {l.user.primaryCentre?.name ?? "PW-IOI"}
                              </div>
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline" className="text-[11px]">
                                {l.type}
                              </Badge>
                            </TableCell>
                            <TableCell className="font-mono text-xs text-slate-700">
                              {l.startDate === l.endDate
                                ? l.startDate
                                : `${l.startDate} → ${l.endDate}`}
                            </TableCell>
                            <TableCell className="text-xs text-slate-700">
                              {l.hoursPerDay}h/day
                            </TableCell>
                            <TableCell className="text-xs text-slate-500 max-w-[220px] truncate">
                              {l.reason ?? "—"}
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <Button
                                  type="button"
                                  size="sm"
                                  disabled={reviewingId === l.id}
                                  onClick={() =>
                                    handleReviewLeave(l.id, "APPROVE")
                                  }
                                  className="h-7 px-2.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  Approve
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={reviewingId === l.id}
                                  onClick={() =>
                                    handleReviewLeave(l.id, "REJECT")
                                  }
                                  className="h-7 px-2.5 text-xs text-rose-700 border-rose-200 hover:bg-rose-50 gap-1"
                                >
                                  <X className="h-3.5 w-3.5" />
                                  Reject
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* TAB 2: HOLIDAY CALENDAR */}
        <TabsContent value="holidays" className="space-y-6">
          {holidayFeedback && (
            <div
              role="status"
              className={`rounded-lg border px-4 py-2.5 text-xs font-medium ${
                holidayFeedback.kind === "success"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-rose-200 bg-rose-50 text-rose-700"
              }`}
            >
              {holidayFeedback.message}
            </div>
          )}

          {isAdmin && (
            <Card
              data-testid="admin-add-holiday-card"
              className="border-slate-200 shadow-xs"
            >
              <CardHeader className="pb-3">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F0FDFA] text-[#0F766E]">
                    <Plus className="h-4 w-4" />
                  </div>
                  <div>
                    <CardTitle className="text-sm font-semibold text-slate-900">
                      Add Holiday (Admin)
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Create an organization-wide or centre-specific holiday
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={handleAddHoliday}
                  className="grid gap-3 sm:grid-cols-12 items-end"
                >
                  <div className="sm:col-span-4">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Holiday Name
                    </label>
                    <input
                      type="text"
                      required
                      value={holidayName}
                      onChange={(e) => setHolidayName(e.target.value)}
                      placeholder="e.g. Founders Day"
                      className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm focus:border-[#0F766E] focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Date
                    </label>
                    <input
                      type="date"
                      required
                      value={holidayDate}
                      onChange={(e) => setHolidayDate(e.target.value)}
                      className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm focus:border-[#0F766E] focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Centre / Scope
                    </label>
                    <select
                      value={holidayScope}
                      onChange={(e) => setHolidayScope(e.target.value)}
                      className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm focus:border-[#0F766E] focus:outline-none"
                    >
                      <option value="org-wide">Org-Wide (All Centres)</option>
                      {centres.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.code})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2 flex flex-col gap-2">
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={holidayOptional}
                        onChange={(e) => setHolidayOptional(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      Optional
                    </label>
                    <Button
                      type="submit"
                      size="sm"
                      disabled={addingHoliday}
                      className="w-full bg-[#0F766E] hover:bg-[#115E59] text-white text-xs h-8"
                    >
                      {addingHoliday ? "Adding..." : "Add Holiday"}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}

          <Card className="border-slate-200 shadow-xs">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-50 text-sky-600">
                    <Calendar className="h-4 w-4" />
                  </div>
                  <div>
                    <CardTitle className="text-sm font-semibold text-slate-900">
                      Holiday Calendar
                    </CardTitle>
                    <CardDescription className="text-xs">
                      {filteredHolidays.length} holiday
                      {filteredHolidays.length === 1 ? "" : "s"} shown
                    </CardDescription>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <label
                    htmlFor="holiday-centre-filter"
                    className="text-xs font-medium text-slate-500"
                  >
                    Filter:
                  </label>
                  <select
                    id="holiday-centre-filter"
                    value={centreFilter}
                    onChange={(e) => setCentreFilter(e.target.value)}
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-[#0F766E] focus:outline-none"
                  >
                    <option value="all">All Holidays</option>
                    <option value="org-wide">Org-Wide Only</option>
                    {centres.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="rounded-lg border border-slate-200 overflow-x-auto">
                <Table>
                  <TableHeader className="bg-slate-50/80">
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Day</TableHead>
                      <TableHead>Holiday</TableHead>
                      <TableHead>Scope</TableHead>
                      <TableHead>Type</TableHead>
                      {isAdmin && (
                        <TableHead className="text-right">Action</TableHead>
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredHolidays.map((h) => (
                      <TableRow key={h.id}>
                        <TableCell className="font-mono text-xs text-slate-700">
                          {h.date}
                        </TableCell>
                        <TableCell className="text-xs text-slate-500">
                          {formatDayLabel(h.date)}
                        </TableCell>
                        <TableCell className="text-xs font-medium text-slate-900">
                          {h.name}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={
                              h.orgUnit
                                ? "bg-sky-50 text-sky-700 border-sky-200 text-[11px]"
                                : "bg-[#F0FDFA] text-[#0F766E] border-teal-200 text-[11px]"
                            }
                          >
                            {h.orgUnit ? h.orgUnit.name : "Org-Wide"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-slate-600">
                          {h.isOptional ? "Optional" : "Mandatory"}
                        </TableCell>
                        {isAdmin && (
                          <TableCell className="text-right">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDeleteHoliday(h.id)}
                              aria-label={`Delete ${h.name}`}
                              className="h-7 px-2 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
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
