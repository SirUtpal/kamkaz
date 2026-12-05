"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type {
  SystemRole,
  TaskApprovalStatus,
  TaskPriority,
  TaskStatus,
  TaskType,
} from "@prisma/client";
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Check,
  Clock,
  History,
  Sparkles,
  UserCheck,
} from "lucide-react";
import {
  canAssignTasksRole,
  isAcademicHead,
  isManagerialRole,
  SYSTEM_ROLE_LABELS,
} from "@/lib/permissions";
import {
  TASK_APPROVAL_BADGE,
  TASK_TYPE_META,
  TASK_TYPE_OPTIONS,
} from "@/lib/task-meta";
import {
  CriticalTaskPopup,
  type CriticalPopupPayload,
} from "@/components/tasks/critical-task-popup";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export interface SerializedAuditLog {
  id: string;
  action: string;
  fromValue: unknown;
  toValue: unknown;
  note: string | null;
  createdAt: string;
  actor: {
    id: string;
    employeeCode: string;
    name: string;
    systemRole: SystemRole;
  };
}

export interface SerializedTaskDetail {
  id: string;
  code: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  taskType: TaskType;
  approvalStatus: TaskApprovalStatus;
  requiresManagerApproval?: boolean;
  criticalJustification: string | null;
  estimatedHours: number;
  startDate: string;
  dueDate: string;
  completedAt: string | null;
  wasRecommended: boolean;
  overrideReason: string | null;
  orgUnit: { id: string; code: string; name: string; type: string };
  assignee: {
    id: string;
    employeeCode: string;
    name: string;
    systemRole: SystemRole;
    designation: string | null;
    managerId?: string | null;
  } | null;
  assignees?: Array<{
    userId: string;
    allocatedHours: number;
    user: {
      id: string;
      employeeCode: string;
      name: string;
      systemRole: SystemRole;
      designation: string | null;
      managerId?: string | null;
    };
  }>;
  creator: { id: string; employeeCode: string; name: string; systemRole: SystemRole };
  approvedBy: { id: string; employeeCode: string; name: string } | null;
  pendingApprover?: { id: string; employeeCode: string; name: string } | null;
  recommendedUser: { id: string; employeeCode: string; name: string } | null;
  requiredSkills: Array<{
    id: string;
    minProficiency: number;
    skill: { id: string; name: string; category: string };
  }>;
  auditLogs: SerializedAuditLog[];
  timesheets: Array<{
    id: string;
    workDate: string;
    hoursLogged: number;
    status: string;
    user: { id: string; employeeCode: string; name: string };
  }>;
}

interface TaskDetailProps {
  currentUserId: string;
  currentUserRole: SystemRole;
  todayIso: string;
  initialTask: SerializedTaskDetail;
  assignableUsers: Array<{
    id: string;
    employeeCode: string;
    name: string;
    systemRole: SystemRole;
  }>;
}

const STATUS_BADGE: Record<TaskStatus, string> = {
  TODO: "bg-slate-100 text-slate-700 border-slate-200",
  IN_PROGRESS: "bg-sky-50 text-sky-700 border-sky-200",
  IN_REVIEW: "bg-[#F0FDFA] text-[#0F766E] border-teal-200",
  BLOCKED: "bg-rose-50 text-rose-700 border-rose-200",
  COMPLETED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  CANCELLED: "bg-slate-100 text-slate-400 border-slate-200",
};

const ACTION_BADGE: Record<string, string> = {
  CREATED: "bg-slate-100 text-slate-700 border-slate-200",
  ASSIGNED: "bg-[#F0FDFA] text-[#0F766E] border-teal-200",
  SMART_OVERRIDE: "bg-amber-50 text-amber-800 border-amber-200",
  STATUS_CHANGED: "bg-sky-50 text-sky-700 border-sky-200",
  UPDATED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  TASK_APPROVED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  TASK_REJECTED: "bg-rose-50 text-rose-700 border-rose-200",
  LEVEL_2_ESCALATION: "bg-rose-100 text-rose-800 border-rose-300",
};

export function TaskDetailClient({
  currentUserId,
  currentUserRole,
  todayIso,
  initialTask,
  assignableUsers,
}: TaskDetailProps) {
  const router = useRouter();
  const [task, setTask] = useState<SerializedTaskDetail>(initialTask);
  const [status, setStatus] = useState<TaskStatus>(initialTask.status);
  const [priority, setPriority] = useState<TaskPriority>(initialTask.priority);
  const [taskType, setTaskType] = useState<TaskType>(initialTask.taskType);
  const [dueDate, setDueDate] = useState<string>(initialTask.dueDate);
  const [criticalPopupData, setCriticalPopupData] =
    useState<CriticalPopupPayload | null>(null);
  const [assigneeIds, setAssigneeIds] = useState<string[]>(
    initialTask.assignees && initialTask.assignees.length > 0
      ? initialTask.assignees.map((a) => a.userId)
      : initialTask.assignee
        ? [initialTask.assignee.id]
        : []
  );
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);

  const canManageFields = canAssignTasksRole(currentUserRole);
  const canReassign = canManageFields || task.creator.id === currentUserId;

  const isOverdue =
    task.dueDate < todayIso &&
    task.status !== "COMPLETED" &&
    task.status !== "CANCELLED";

  const isDirectAssigneeManager =
    task.assignee?.managerId === currentUserId ||
    (task.assignees?.some((a) => a.user.managerId === currentUserId) ?? false);
  const isDesignatedApprover =
    task.pendingApprover?.id === currentUserId || isDirectAssigneeManager;

  const canApproveSelfTask =
    task.approvalStatus === "PENDING_APPROVAL" &&
    (isAcademicHead(currentUserRole) ||
      (task.creator.id !== currentUserId &&
        (isDesignatedApprover ||
          (isManagerialRole(currentUserRole) && !task.requiresManagerApproval))));

  async function handleApprovalDecision(decision: "APPROVE" | "REJECT") {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          approvalAction: decision,
          note: note.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          kind: "error",
          message: data.error ?? "Failed to update approval status",
        });
        return;
      }
      setTask({
        ...data.task,
        startDate: String(data.task.startDate).slice(0, 10),
        dueDate: String(data.task.dueDate).slice(0, 10),
        completedAt: data.task.completedAt
          ? String(data.task.completedAt)
          : null,
        auditLogs: data.task.auditLogs.map((log: SerializedAuditLog) => ({
          ...log,
          createdAt: String(log.createdAt),
        })),
      });
      setFeedback({
        kind: "success",
        message:
          decision === "APPROVE"
            ? "Task approved and included in official utilization."
            : "Task rejected.",
      });
      router.refresh();
    } catch {
      setFeedback({
        kind: "error",
        message: "Network error processing approval",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveUpdate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const payload: Record<string, unknown> = {
        status,
        note: note.trim() || undefined,
      };
      if (canManageFields) {
        payload.priority = priority;
        payload.taskType = taskType;
        if (dueDate && dueDate !== task.dueDate) {
          payload.dueDate = dueDate;
        }
      }
      if (canReassign) {
        payload.assigneeId = assigneeIds[0] ?? null;
        payload.assigneeIds = assigneeIds;
      }

      const res = await fetch(`/api/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          kind: "error",
          message: data.error ?? "Failed to update task",
        });
        return;
      }

      const nextTask: SerializedTaskDetail = {
        ...data.task,
        startDate: String(data.task.startDate).slice(0, 10),
        dueDate: String(data.task.dueDate).slice(0, 10),
        completedAt: data.task.completedAt
          ? String(data.task.completedAt)
          : null,
        auditLogs: data.task.auditLogs.map((log: SerializedAuditLog) => ({
          ...log,
          createdAt: String(log.createdAt),
        })),
      };
      setTask(nextTask);
      setPriority(data.task.priority);
      setTaskType(data.task.taskType);
      setDueDate(nextTask.dueDate);
      setNote("");
      if (
        data.autoCritical ||
        (Array.isArray(data.notifiedUsers) && data.notifiedUsers.length > 0)
      ) {
        const updatedAssignees: string[] =
          nextTask.assignees && nextTask.assignees.length > 0
            ? nextTask.assignees.map((a) => a.user.name)
            : nextTask.assignee
              ? [nextTask.assignee.name]
              : [];
        setCriticalPopupData({
          taskCode: nextTask.code,
          taskTitle: nextTask.title,
          taskType: nextTask.taskType,
          dueDate: nextTask.dueDate,
          priority: nextTask.priority,
          assigneeNames: updatedAssignees,
          requiresHodApproval: Boolean(data.requiresHodApproval),
          hodApprover: data.hodApprover ?? null,
          notifiedUsers: Array.isArray(data.notifiedUsers)
            ? data.notifiedUsers
            : [],
        });
      }
      setFeedback({
        kind: "success",
        message: "Task updated and recorded in audit history.",
      });
      router.refresh();
    } catch {
      setFeedback({
        kind: "error",
        message: "Network error saving task update",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/tasks"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#0F766E]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Tasks
        </Link>
      </div>

      {/* Header Card */}
      <Card className="border-slate-200 shadow-xs">
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-bold text-[#0F766E]">
                  {task.code}
                </span>
                <Badge
                  variant="outline"
                  className={`text-xs font-semibold ${STATUS_BADGE[task.status]}`}
                >
                  {task.status}
                </Badge>
                <Badge variant="outline" className="text-xs">
                  {task.priority}
                </Badge>
                <Badge
                  variant="outline"
                  className={`text-xs font-medium ${(TASK_TYPE_META[task.taskType] ?? TASK_TYPE_META.OTHERS).badgeClass}`}
                >
                  {(TASK_TYPE_META[task.taskType] ?? TASK_TYPE_META.OTHERS).label}
                </Badge>
                {task.approvalStatus !== "APPROVED" && (
                  <Badge
                    variant="outline"
                    className={`text-xs font-semibold ${TASK_APPROVAL_BADGE[task.approvalStatus].badgeClass}`}
                  >
                    {task.approvalStatus === "PENDING_APPROVAL" &&
                    task.requiresManagerApproval
                      ? "Pending Manager Approval"
                      : TASK_APPROVAL_BADGE[task.approvalStatus].label}
                  </Badge>
                )}
                {isOverdue && (
                  <Badge variant="destructive" className="text-xs">
                    Overdue
                  </Badge>
                )}
                {task.wasRecommended && (
                  <Badge className="bg-[#F0FDFA] text-[#0F766E] border border-teal-200 hover:bg-[#F0FDFA] text-xs gap-1">
                    <Sparkles className="h-3 w-3" />
                    Smart Assigned
                  </Badge>
                )}
              </div>
              <CardTitle className="text-lg font-bold text-slate-900">
                {task.title}
              </CardTitle>
              <CardDescription className="text-xs text-slate-600">
                {task.description ?? "No description provided."}
              </CardDescription>
              {task.criticalJustification && (
                <div className="mt-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">
                      Level-2 Critical 24h Justification:{" "}
                    </span>
                    {task.criticalJustification}
                  </div>
                </div>
              )}
            </div>
            {canApproveSelfTask && (
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  size="sm"
                  disabled={saving}
                  onClick={() => handleApprovalDecision("APPROVE")}
                  className="h-8 bg-emerald-600 hover:bg-emerald-700 text-white text-xs gap-1"
                >
                  <Check className="h-3.5 w-3.5" />
                  Approve Task
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={saving}
                  onClick={() => handleApprovalDecision("REJECT")}
                  className="h-8 border-rose-200 text-rose-700 hover:bg-rose-50 text-xs"
                >
                  Reject
                </Button>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 border-t border-slate-100 pt-4 text-xs">
          <div>
            <div className="text-slate-500">Team / OrgUnit</div>
            <div className="font-semibold text-slate-900 mt-0.5">
              {task.orgUnit.name} ({task.orgUnit.code})
            </div>
          </div>
          <div>
            <div className="text-slate-500 flex items-center gap-1">
              <UserCheck className="h-3.5 w-3.5" />
              {task.assignees && task.assignees.length > 1
                ? `Assignees (${task.assignees.length})`
                : "Assignee"}
            </div>
            <div className="font-semibold text-slate-900 mt-0.5">
              {task.assignees && task.assignees.length > 0
                ? task.assignees
                    .map(
                      (a) =>
                        `${a.user.name} (${a.allocatedHours}h)`
                    )
                    .join(", ")
                : task.assignee
                  ? `${task.assignee.name} (${task.assignee.employeeCode})`
                  : "Unassigned"}
            </div>
          </div>
          <div>
            <div className="text-slate-500 flex items-center gap-1">
              <Calendar className="h-3.5 w-3.5" />
              Window
            </div>
            <div className="font-mono font-semibold text-slate-900 mt-0.5">
              {task.startDate} → {task.dueDate}
            </div>
          </div>
          <div>
            <div className="text-slate-500 flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              Estimated Effort
            </div>
            <div className="font-semibold text-slate-900 mt-0.5">
              {task.estimatedHours}h
              {task.assignees && task.assignees.length > 1
                ? ` (${task.assignees[0].allocatedHours}h × ${task.assignees.length})`
                : ""}
              {task.completedAt
                ? ` · Completed ${task.completedAt.slice(0, 10)}`
                : ""}
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-12 items-start">
        {/* Update Controls */}
        <Card className="lg:col-span-5 border-slate-200 shadow-xs">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold text-slate-900">
              Update Task &amp; Status
            </CardTitle>
            <CardDescription className="text-xs">
              Every change is logged to the task audit trail
            </CardDescription>
          </CardHeader>
          <CardContent>
            {feedback && (
              <div
                role="status"
                className={`mb-3 rounded-md border px-3 py-2 text-xs font-medium ${
                  feedback.kind === "success"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-rose-200 bg-rose-50 text-rose-700"
                }`}
              >
                {feedback.message}
              </div>
            )}

            <form onSubmit={handleSaveUpdate} className="space-y-3.5">
              <div>
                <label
                  htmlFor="detail-status"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Status
                </label>
                <select
                  id="detail-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as TaskStatus)}
                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm"
                >
                  <option value="TODO">TODO</option>
                  <option value="IN_PROGRESS">IN_PROGRESS</option>
                  <option value="IN_REVIEW">IN_REVIEW</option>
                  <option value="BLOCKED">BLOCKED</option>
                  <option value="COMPLETED">COMPLETED</option>
                  <option value="CANCELLED">CANCELLED</option>
                </select>
              </div>

              {canManageFields && (
                <>
                  <div>
                    <label
                      htmlFor="detail-task-type"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Task Type
                    </label>
                    <select
                      id="detail-task-type"
                      value={taskType}
                      onChange={(e) => setTaskType(e.target.value as TaskType)}
                      className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm"
                    >
                      {TASK_TYPE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="detail-priority"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Priority
                    </label>
                    <select
                      id="detail-priority"
                      value={priority}
                      onChange={(e) =>
                        setPriority(e.target.value as TaskPriority)
                      }
                      className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm"
                    >
                      <option value="LOW">LOW</option>
                      <option value="MEDIUM">MEDIUM</option>
                      <option value="HIGH">HIGH</option>
                      <option value="CRITICAL">CRITICAL</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="detail-due-date"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Due Date
                    </label>
                    <input
                      id="detail-due-date"
                      type="date"
                      min={task.startDate}
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm"
                    />
                  </div>
                </>
              )}

              {canReassign && (
                <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="block text-xs font-medium text-slate-700">
                        Assignees ({assigneeIds.length} selected)
                      </span>
                      {assigneeIds.length > 0 && (
                        <span className="text-[11px] font-medium text-[#0F766E]">
                          {Math.round(
                            (task.estimatedHours / assigneeIds.length) * 100
                          ) / 100}
                          h each
                        </span>
                      )}
                    </div>
                    <div className="max-h-40 overflow-y-auto rounded-md border border-slate-200 bg-white divide-y divide-slate-100">
                      {assignableUsers.map((u) => {
                        const checked = assigneeIds.includes(u.id);
                        return (
                          <label
                            key={u.id}
                            className={`flex items-center justify-between px-2.5 py-1.5 text-xs cursor-pointer hover:bg-slate-50 ${
                              checked ? "bg-teal-50/50" : ""
                            }`}
                          >
                            <span className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setAssigneeIds((prev) =>
                                    prev.includes(u.id)
                                      ? prev.filter((id) => id !== u.id)
                                      : [...prev, u.id]
                                  )
                                }
                                className="rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
                              />
                              <span className="font-medium text-slate-900">
                                {u.name}
                              </span>
                              <span className="font-mono text-[11px] text-slate-400">
                                {u.employeeCode}
                              </span>
                            </span>
                            {checked && assigneeIds.length > 0 && (
                              <span className="font-mono text-[11px] font-semibold text-[#0F766E]">
                                {Math.round(
                                  (task.estimatedHours / assigneeIds.length) *
                                    100
                                ) / 100}
                                h
                              </span>
                            )}
                          </label>
                        );
                      })}
                    </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="detail-note"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Audit Note (Optional)
                </label>
                <input
                  id="detail-note"
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Reason or progress update..."
                  className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm"
                />
              </div>

              <Button
                type="submit"
                disabled={saving}
                className="w-full bg-[#0F766E] hover:bg-[#115E59] text-white text-xs h-9"
              >
                {saving ? "Saving..." : "Save Changes"}
              </Button>
            </form>

            {task.requiredSkills.length > 0 && (
              <div className="mt-5 pt-4 border-t border-slate-100">
                <div className="text-xs font-semibold text-slate-700 mb-2">
                  Required Skills
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {task.requiredSkills.map((rs) => (
                    <Badge
                      key={rs.id}
                      variant="secondary"
                      className="text-xs bg-slate-100 text-slate-700"
                    >
                      {rs.skill.name} (Min {rs.minProficiency}/5)
                    </Badge>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Chronological Task Audit History */}
        <Card className="lg:col-span-7 border-slate-200 shadow-xs">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F0FDFA] text-[#0F766E]">
                  <History className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="text-sm font-semibold text-slate-900">
                    Complete Task Audit History
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Chronological trail of creation, assignments, overrides, and
                    status transitions
                  </CardDescription>
                </div>
              </div>
              <Badge variant="outline" className="text-xs">
                {task.auditLogs.length} Events
              </Badge>
            </div>
          </CardHeader>
          <CardContent>
            <ol
              data-testid="task-audit-timeline"
              className="relative border-l border-slate-200 ml-3 space-y-4 pl-5"
            >
              {task.auditLogs.map((log) => (
                <li key={log.id} className="relative">
                  <span className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full bg-[#0F766E] ring-4 ring-white" />
                  <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          variant="outline"
                          className={`text-[10px] font-semibold ${
                            ACTION_BADGE[log.action] ??
                            "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {log.action}
                        </Badge>
                        <span className="text-xs font-medium text-slate-900">
                          {log.actor.name}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          ({SYSTEM_ROLE_LABELS[log.actor.systemRole]})
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-400">
                        {new Date(log.createdAt).toLocaleString()}
                      </span>
                    </div>
                    {log.note && (
                      <p className="mt-1.5 text-xs text-slate-700">{log.note}</p>
                    )}
                    {(log.fromValue !== null || log.toValue !== null) && (
                      <div className="mt-1.5 font-mono text-[11px] text-slate-500 flex flex-wrap gap-2">
                        {log.fromValue !== null && (
                          <span>from: {JSON.stringify(log.fromValue)}</span>
                        )}
                        {log.toValue !== null && (
                          <span>to: {JSON.stringify(log.toValue)}</span>
                        )}
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      </div>
      <CriticalTaskPopup
        data={criticalPopupData}
        onClose={() => setCriticalPopupData(null)}
      />
    </div>
  );
}
