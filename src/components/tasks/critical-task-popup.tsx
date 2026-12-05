"use client";

import React from "react";
import type { TaskPriority, TaskType } from "@prisma/client";
import { AlertTriangle, BellRing, CheckCircle2, ShieldAlert } from "lucide-react";
import { SYSTEM_ROLE_LABELS } from "@/lib/permissions";
import type { NotifiedEscalationUser } from "@/lib/task-escalation";
import { TASK_TYPE_META } from "@/lib/task-meta";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export interface CriticalPopupPayload {
  taskCode: string;
  taskTitle: string;
  taskType: TaskType;
  dueDate: string;
  priority: TaskPriority;
  assigneeNames: string[];
  requiresHodApproval: boolean;
  hodApprover: NotifiedEscalationUser | null;
  notifiedUsers: NotifiedEscalationUser[];
}

export function CriticalTaskPopup({
  data,
  onClose,
}: {
  data: CriticalPopupPayload | null;
  onClose: () => void;
}) {
  if (!data) return null;

  const typeMeta = TASK_TYPE_META[data.taskType] ?? TASK_TYPE_META.OTHERS;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Critical Task Auto-Flagged & Escalated"
      data-testid="critical-task-popup"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px]"
    >
      <Card className="w-full max-w-lg border-rose-300 bg-white shadow-2xl overflow-hidden">
        <CardHeader className="pb-3 border-b border-rose-200 bg-rose-50">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-full bg-rose-600 text-white flex items-center justify-center shrink-0">
                <AlertTriangle className="h-4 w-4" />
              </div>
              <div>
                <CardTitle className="text-sm font-bold text-rose-950">
                  Critical Task Alert (Same-Day Deadline)
                </CardTitle>
                <CardDescription className="text-xs text-rose-800">
                  Automatically flagged as{" "}
                  <span className="font-bold">CRITICAL</span> priority due to
                  same-day completion deadline ({data.dueDate}).
                </CardDescription>
              </div>
            </div>
            <Badge className="bg-rose-600 text-white hover:bg-rose-600 text-[10px] font-bold">
              {data.priority}
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="pt-4 space-y-3.5 text-xs">
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono font-bold text-[#0F766E]">
                {data.taskCode}
              </span>
              <Badge
                variant="outline"
                className={`text-[10px] font-medium ${typeMeta.badgeClass}`}
              >
                {typeMeta.label}
              </Badge>
            </div>
            <div className="text-sm font-semibold text-slate-900">
              {data.taskTitle}
            </div>
            <div className="text-slate-600">
              Assigned to:{" "}
              <span className="font-medium text-slate-900">
                {data.assigneeNames.length > 0
                  ? data.assigneeNames.join(", ")
                  : "Unassigned"}
              </span>
            </div>
          </div>

          {data.requiresHodApproval && (
            <div
              data-testid="critical-popup-hod-approval"
              className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950 space-y-1"
            >
              <div className="font-semibold flex items-center gap-1.5">
                <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0" />
                HOD Approval Required Before Activation
              </div>
              <p className="text-amber-900">
                Because a same-day <span className="font-semibold">Teaching</span>{" "}
                class was scheduled by an Academic Coordinator, approval from{" "}
                <span className="font-semibold">
                  {data.hodApprover?.name ?? "Department HOD"}
                </span>{" "}
                is required (<span className="font-mono">PENDING_APPROVAL</span>
                ).
              </p>
            </div>
          )}

          <div
            data-testid="critical-popup-notified-users"
            className="rounded-lg border border-rose-200 bg-rose-50/60 p-3 space-y-1.5"
          >
            <div className="font-semibold text-rose-950 flex items-center gap-1.5">
              <BellRing className="h-3.5 w-3.5 text-rose-600 shrink-0" />
              One-Level-Higher Escalation Notification Sent
            </div>
            {data.notifiedUsers.length > 0 ? (
              <ul className="space-y-1 text-rose-900">
                {data.notifiedUsers.map((u) => (
                  <li key={u.id} className="flex items-center justify-between gap-2">
                    <span className="font-medium">
                      {u.name}{" "}
                      <span className="font-mono text-[11px] text-rose-700">
                        ({u.employeeCode})
                      </span>
                    </span>
                    <Badge
                      variant="outline"
                      className="border-rose-300 bg-white text-rose-800 text-[10px]"
                    >
                      {SYSTEM_ROLE_LABELS[u.systemRole]}
                    </Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-rose-800">
                CRITICAL priority and audit trail recorded at top leadership tier.
              </p>
            )}
          </div>

          <div className="flex justify-end pt-1">
            <Button
              type="button"
              size="sm"
              data-testid="acknowledge-critical-popup"
              onClick={onClose}
              className="bg-rose-600 hover:bg-rose-700 text-white text-xs gap-1.5"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Acknowledge
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
