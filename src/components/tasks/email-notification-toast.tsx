"use client";

import React from "react";
import { AlertTriangle, CheckCircle2, MailCheck, MailWarning, X } from "lucide-react";
import type { TaskEmailNotificationResult } from "@/lib/mailer";

export interface EmailToastItem {
  id: string;
  taskCode: string;
  status: TaskEmailNotificationResult["status"];
  text: string;
}

export function formatEmailToastText(
  item: TaskEmailNotificationResult
): string {
  if (item.status === "EMAIL_NOT_FOUND") {
    return `Task created, but email not found for ${item.assigneeName}. No email or calendar invite was sent.`;
  }
  if (item.status === "SENT") {
    return `Task created & calendar invite sent to ${item.recipient ?? item.assigneeName}.`;
  }
  return `Task created, but email delivery failed for ${item.recipient ?? item.assigneeName}${item.error ? `: ${item.error}` : "."}`;
}

export function buildEmailToastItems(
  taskCode: string,
  responseData: {
    emailNotification?: TaskEmailNotificationResult | null;
    emailNotifications?: TaskEmailNotificationResult[] | null;
  }
): EmailToastItem[] {
  const rawItems: TaskEmailNotificationResult[] =
    Array.isArray(responseData.emailNotifications) &&
    responseData.emailNotifications.length > 0
      ? responseData.emailNotifications
      : responseData.emailNotification
        ? [responseData.emailNotification]
        : [];

  return rawItems.map((item, idx) => ({
    id: `${taskCode}-${item.assigneeId ?? idx}-${Date.now()}`,
    taskCode,
    status: item.status,
    text: formatEmailToastText(item),
  }));
}

export function EmailNotificationToastStack({
  items,
  onDismiss,
}: {
  items: EmailToastItem[];
  onDismiss: (id: string) => void;
}) {
  if (items.length === 0) return null;

  return (
    <div
      aria-live="polite"
      data-testid="email-notification-toast-stack"
      className="fixed bottom-4 right-4 z-[70] flex w-full max-w-md flex-col gap-2 px-4 sm:px-0"
    >
      {items.map((item) => {
        const isSent = item.status === "SENT";
        const isMissing = item.status === "EMAIL_NOT_FOUND";
        return (
          <div
            key={item.id}
            role={isSent ? "status" : "alert"}
            data-testid={
              isMissing
                ? "email-toast-not-found"
                : isSent
                  ? "email-toast-sent"
                  : "email-toast-failed"
            }
            className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-3 shadow-lg backdrop-blur-xs ${
              isSent
                ? "border-emerald-200 bg-emerald-50/95 text-emerald-950"
                : isMissing
                  ? "border-amber-300 bg-amber-50/95 text-amber-950"
                  : "border-rose-200 bg-rose-50/95 text-rose-950"
            }`}
          >
            {isSent ? (
              <MailCheck className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : isMissing ? (
              <MailWarning className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0 flex-1 text-xs leading-relaxed">
              <div className="font-semibold flex items-center gap-1.5">
                <span className="font-mono">{item.taskCode}</span>
                <span>·</span>
                <span>
                  {isSent
                    ? "Invite Sent"
                    : isMissing
                      ? "Email Not Found"
                      : "Email Failed"}
                </span>
              </div>
              <p className="mt-0.5">{item.text}</p>
            </div>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => onDismiss(item.id)}
              className="rounded p-1 text-slate-400 hover:bg-black/5 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function EmailNotificationInlineBanner({
  items,
  onDismissAll,
}: {
  items: EmailToastItem[];
  onDismissAll?: () => void;
}) {
  if (items.length === 0) return null;

  return (
    <div className="space-y-2" data-testid="email-notification-inline-banners">
      {items.map((item) => {
        const isSent = item.status === "SENT";
        const isMissing = item.status === "EMAIL_NOT_FOUND";
        return (
          <div
            key={item.id}
            role={isSent ? "status" : "alert"}
            className={`flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs ${
              isSent
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : isMissing
                  ? "border-amber-300 bg-amber-50 text-amber-900"
                  : "border-rose-200 bg-rose-50 text-rose-900"
            }`}
          >
            <div className="flex items-center gap-2">
              {isSent ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
              )}
              <span className="font-medium">{item.text}</span>
            </div>
            {onDismissAll && (
              <button
                type="button"
                aria-label="Close email banner"
                onClick={onDismissAll}
                className="rounded p-0.5 opacity-60 hover:opacity-100 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
