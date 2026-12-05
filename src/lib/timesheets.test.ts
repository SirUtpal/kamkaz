import { describe, expect, it } from "vitest";
import {
  LeaveStatus,
  SystemRole,
  TaskStatus,
  TimesheetStatus,
} from "@prisma/client";
import { calculateUserCapacity } from "./capacity";
import {
  canEditOrSubmitTimesheet,
  canReviewTimesheet,
  resolveOwnerUpdate,
  resolveReviewerAction,
  summarizeTimesheetHours,
  upsertTimesheetSchema,
} from "./timesheets";

describe("Timesheet validation and state transitions", () => {
  it("validates hoursLogged bounds and workDate format", () => {
    expect(
      upsertTimesheetSchema.safeParse({
        taskId: "t1",
        workDate: "2026-11-23",
        hoursLogged: 4.5,
      }).success
    ).toBe(true);

    expect(
      upsertTimesheetSchema.safeParse({
        taskId: "t1",
        workDate: "2026-11-23",
        hoursLogged: 0, // below 0.25
      }).success
    ).toBe(false);

    expect(
      upsertTimesheetSchema.safeParse({
        taskId: "t1",
        workDate: "2026-11-23",
        hoursLogged: 25, // above 24
      }).success
    ).toBe(false);
  });

  it("supports DRAFT -> SUBMITTED -> APPROVED/REJECTED and REJECTED -> SUBMITTED transitions", () => {
    const submitted = resolveOwnerUpdate({
      currentStatus: TimesheetStatus.DRAFT,
      action: "SUBMIT",
      hoursLogged: 6,
    });
    expect(submitted.ok).toBe(true);
    if (submitted.ok) {
      expect(submitted.data.status).toBe(TimesheetStatus.SUBMITTED);
      expect(submitted.data.submittedAt).toBeInstanceOf(Date);
    }

    const approved = resolveReviewerAction({
      currentStatus: TimesheetStatus.SUBMITTED,
      action: "APPROVE",
    });
    expect(approved.ok).toBe(true);
    if (approved.ok) {
      expect(approved.data.status).toBe(TimesheetStatus.APPROVED);
      expect(approved.data.rejectionReason).toBeNull();
    }

    // Cannot reject without reason
    const missingReason = resolveReviewerAction({
      currentStatus: TimesheetStatus.SUBMITTED,
      action: "REJECT",
      rejectionReason: "   ",
    });
    expect(missingReason.ok).toBe(false);

    // Valid reject
    const rejected = resolveReviewerAction({
      currentStatus: TimesheetStatus.SUBMITTED,
      action: "REJECT",
      rejectionReason: "Hours exceed task estimate",
    });
    expect(rejected.ok).toBe(true);
    if (rejected.ok) {
      expect(rejected.data.status).toBe(TimesheetStatus.REJECTED);
      expect(rejected.data.rejectionReason).toBe("Hours exceed task estimate");
    }

    // Re-submit after rejection clears rejectionReason
    const resubmitted = resolveOwnerUpdate({
      currentStatus: TimesheetStatus.REJECTED,
      action: "SUBMIT",
      hoursLogged: 4,
    });
    expect(resubmitted.ok).toBe(true);
    if (resubmitted.ok) {
      expect(resubmitted.data.status).toBe(TimesheetStatus.SUBMITTED);
      expect(resubmitted.data.rejectionReason).toBeNull();
    }

    // Cannot edit or approve invalid states
    expect(
      resolveOwnerUpdate({
        currentStatus: TimesheetStatus.APPROVED,
        action: "SAVE_DRAFT",
      }).ok
    ).toBe(false);
    expect(
      resolveReviewerAction({
        currentStatus: TimesheetStatus.DRAFT,
        action: "APPROVE",
      }).ok
    ).toBe(false);
  });

  it("enforces owner edit rights and scoped reviewer RBAC", () => {
    expect(
      canEditOrSubmitTimesheet({
        actorId: "u1",
        ownerId: "u1",
        currentStatus: TimesheetStatus.DRAFT,
      })
    ).toBe(true);
    expect(
      canEditOrSubmitTimesheet({
        actorId: "u2",
        ownerId: "u1",
        currentStatus: TimesheetStatus.DRAFT,
      })
    ).toBe(false);
    expect(
      canEditOrSubmitTimesheet({
        actorId: "u1",
        ownerId: "u1",
        currentStatus: TimesheetStatus.SUBMITTED,
      })
    ).toBe(false);

    // Contributor (Faculty) cannot review
    expect(
      canReviewTimesheet({
        actorId: "u2",
        actorRole: SystemRole.FACULTY,
        ownerId: "u1",
        currentStatus: TimesheetStatus.SUBMITTED,
        accessibleUserIds: ["u1", "u2"],
      }).allowed
    ).toBe(false);

    // HOD cannot self-approve
    expect(
      canReviewTimesheet({
        actorId: "hod1",
        actorRole: SystemRole.HOD,
        ownerId: "hod1",
        currentStatus: TimesheetStatus.SUBMITTED,
        accessibleUserIds: ["hod1", "u1"],
      }).allowed
    ).toBe(false);

    // Director cannot review out-of-scope user
    expect(
      canReviewTimesheet({
        actorId: "dir1",
        actorRole: SystemRole.DIRECTOR,
        ownerId: "u-other",
        currentStatus: TimesheetStatus.SUBMITTED,
        accessibleUserIds: ["dir1", "u1"],
      }).allowed
    ).toBe(false);

    // Director can review in-scope SUBMITTED entry
    expect(
      canReviewTimesheet({
        actorId: "dir1",
        actorRole: SystemRole.DIRECTOR,
        ownerId: "u1",
        currentStatus: TimesheetStatus.SUBMITTED,
        accessibleUserIds: ["dir1", "u1"],
      }).allowed
    ).toBe(true);
  });

  it("counts only APPROVED timesheets toward actualHours and actualUtilizationPct", () => {
    const start = new Date(Date.UTC(2026, 10, 23));
    const end = new Date(Date.UTC(2026, 10, 27));
    const entries = [
      { userId: "u1", workDate: start, hoursLogged: 8, status: TimesheetStatus.APPROVED },
      { userId: "u1", workDate: new Date(Date.UTC(2026, 10, 24)), hoursLogged: 6, status: TimesheetStatus.SUBMITTED },
      { userId: "u1", workDate: new Date(Date.UTC(2026, 10, 25)), hoursLogged: 4, status: TimesheetStatus.DRAFT },
      { userId: "u1", workDate: new Date(Date.UTC(2026, 10, 26)), hoursLogged: 5, status: TimesheetStatus.REJECTED },
    ];

    const summary = summarizeTimesheetHours(entries);
    expect(summary.approvedHours).toBe(8);
    expect(summary.submittedHours).toBe(6);
    expect(summary.draftHours).toBe(4);
    expect(summary.rejectedHours).toBe(5);

    const cap = calculateUserCapacity({
      user: {
        id: "u1",
        employeeCode: "PW-005",
        name: "Karan Mehta",
        role: SystemRole.FACULTY,
        designation: "Engineer",
        dailyCapacityHours: 8,
        workingDays: [1, 2, 3, 4, 5],
        primaryCentreId: null,
        primaryCentreName: null,
      },
      rangeStart: start,
      rangeEnd: end,
      holidays: [],
      leaves: [] as Array<{
        userId: string;
        startDate: Date;
        endDate: Date;
        hoursPerDay: number;
        status: LeaveStatus;
      }>,
      tasks: [] as Array<{
        assigneeId: string | null;
        estimatedHours: number;
        startDate: Date;
        dueDate: Date;
        status: TaskStatus;
      }>,
      timesheets: entries,
    });

    expect(cap.actualHours).toBe(8);
    expect(cap.actualUtilizationPct).toBe(20); // 8 / 40 = 20%
  });
});
