import { TimesheetStatus, type SystemRole } from "@prisma/client";
import { z } from "zod";
import { parseDateParam, round2 } from "@/lib/capacity";
import { isAcademicHead, isManagerialRole } from "@/lib/permissions";

export const upsertTimesheetSchema = z.object({
  taskId: z.string().min(1, "Task is required"),
  workDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid workDate (expected YYYY-MM-DD)"),
  hoursLogged: z
    .number()
    .min(0.25, "Minimum 0.25 hours per entry")
    .max(24, "Maximum 24 hours per day"),
  notes: z.string().trim().max(500).optional().nullable(),
  status: z
    .enum([TimesheetStatus.DRAFT, TimesheetStatus.SUBMITTED])
    .optional()
    .default(TimesheetStatus.DRAFT),
});

export const patchTimesheetSchema = z
  .object({
    action: z
      .enum(["SAVE_DRAFT", "SUBMIT", "APPROVE", "REJECT"])
      .optional(),
    hoursLogged: z.number().min(0.25).max(24).optional(),
    notes: z.string().trim().max(500).nullable().optional(),
    rejectionReason: z.string().trim().max(500).nullable().optional(),
  })
  .refine(
    (data) =>
      data.action !== undefined ||
      data.hoursLogged !== undefined ||
      data.notes !== undefined,
    { message: "At least one update field or action is required" }
  );

export function validateWorkDate(workDateStr: string): Date | null {
  return parseDateParam(workDateStr);
}

export function canEditOrSubmitTimesheet(params: {
  actorId: string;
  ownerId: string;
  currentStatus: TimesheetStatus;
}): boolean {
  const { actorId, ownerId, currentStatus } = params;
  if (actorId !== ownerId) return false;
  return (
    currentStatus === TimesheetStatus.DRAFT ||
    currentStatus === TimesheetStatus.REJECTED
  );
}

export function canReviewTimesheet(params: {
  actorId: string;
  actorRole: SystemRole;
  ownerId: string;
  currentStatus: TimesheetStatus;
  accessibleUserIds: string[];
}): { allowed: boolean; reason?: string } {
  const { actorId, actorRole, ownerId, currentStatus, accessibleUserIds } =
    params;

  if (!isManagerialRole(actorRole)) {
    return {
      allowed: false,
      reason: "Only Academic Heads, Directors, and HODs can review timesheets",
    };
  }

  if (currentStatus !== TimesheetStatus.SUBMITTED) {
    return {
      allowed: false,
      reason: `Cannot review a timesheet in ${currentStatus} status (must be SUBMITTED)`,
    };
  }

  if (!isAcademicHead(actorRole) && !accessibleUserIds.includes(ownerId)) {
    return {
      allowed: false,
      reason: "Timesheet belongs to a user outside your team/org scope",
    };
  }

  if (!isAcademicHead(actorRole) && actorId === ownerId) {
    return {
      allowed: false,
      reason: "Directors and HODs cannot review their own timesheets",
    };
  }

  return { allowed: true };
}

export function resolveOwnerUpdate(params: {
  currentStatus: TimesheetStatus;
  action?: "SAVE_DRAFT" | "SUBMIT";
  hoursLogged?: number;
  notes?: string | null;
}):
  | {
      ok: true;
      data: {
        status: TimesheetStatus;
        hoursLogged?: number;
        notes?: string | null;
        submittedAt: Date | null;
        reviewedById: null;
        reviewedAt: null;
        rejectionReason: null;
      };
    }
  | { ok: false; error: string } {
  const { currentStatus, action = "SAVE_DRAFT", hoursLogged, notes } = params;

  if (
    currentStatus !== TimesheetStatus.DRAFT &&
    currentStatus !== TimesheetStatus.REJECTED
  ) {
    return {
      ok: false,
      error: `Cannot edit or submit a timesheet in ${currentStatus} status`,
    };
  }

  const nextStatus =
    action === "SUBMIT" ? TimesheetStatus.SUBMITTED : TimesheetStatus.DRAFT;

  return {
    ok: true,
    data: {
      status: nextStatus,
      ...(hoursLogged !== undefined ? { hoursLogged } : {}),
      ...(notes !== undefined ? { notes } : {}),
      submittedAt: nextStatus === TimesheetStatus.SUBMITTED ? new Date() : null,
      reviewedById: null,
      reviewedAt: null,
      rejectionReason: null,
    },
  };
}

export function resolveReviewerAction(params: {
  currentStatus: TimesheetStatus;
  action: "APPROVE" | "REJECT";
  rejectionReason?: string | null;
}):
  | {
      ok: true;
      data: {
        status: TimesheetStatus;
        rejectionReason: string | null;
        reviewedAt: Date;
      };
    }
  | { ok: false; error: string } {
  const { currentStatus, action, rejectionReason } = params;

  if (currentStatus !== TimesheetStatus.SUBMITTED) {
    return {
      ok: false,
      error: `Cannot ${action.toLowerCase()} a timesheet in ${currentStatus} status`,
    };
  }

  if (action === "REJECT") {
    const trimmed = rejectionReason?.trim() ?? "";
    if (!trimmed) {
      return {
        ok: false,
        error: "Rejection reason is required when rejecting a timesheet",
      };
    }
    return {
      ok: true,
      data: {
        status: TimesheetStatus.REJECTED,
        rejectionReason: trimmed,
        reviewedAt: new Date(),
      },
    };
  }

  return {
    ok: true,
    data: {
      status: TimesheetStatus.APPROVED,
      rejectionReason: null,
      reviewedAt: new Date(),
    },
  };
}

export function summarizeTimesheetHours(
  entries: Array<{ hoursLogged: number; status: TimesheetStatus }>
) {
  let draftHours = 0;
  let submittedHours = 0;
  let approvedHours = 0;
  let rejectedHours = 0;

  for (const e of entries) {
    switch (e.status) {
      case TimesheetStatus.DRAFT:
        draftHours += e.hoursLogged;
        break;
      case TimesheetStatus.SUBMITTED:
        submittedHours += e.hoursLogged;
        break;
      case TimesheetStatus.APPROVED:
        approvedHours += e.hoursLogged;
        break;
      case TimesheetStatus.REJECTED:
        rejectedHours += e.hoursLogged;
        break;
    }
  }

  return {
    draftHours: round2(draftHours),
    submittedHours: round2(submittedHours),
    approvedHours: round2(approvedHours),
    rejectedHours: round2(rejectedHours),
    totalLoggedHours: round2(
      draftHours + submittedHours + approvedHours + rejectedHours
    ),
  };
}
