import { describe, expect, it } from "vitest";
import {
  SystemRole,
  TaskApprovalStatus,
  TaskPriority,
  TaskStatus,
} from "@prisma/client";
import {
  calculateUserCapacity,
  computeTaskPeriodHours,
  type CapacityTaskInput,
  type CapacityUserInput,
} from "./capacity";
import {
  formatLevel2EscalationMessage,
  isCritical24HourAssignment,
  resolveUpwardEscalationRecipientIds,
} from "./task-meta";

const WEEK_START = new Date(Date.UTC(2026, 10, 30)); // Mon Nov 30, 2026
const WEEK_END = new Date(Date.UTC(2026, 11, 4)); // Fri Dec 4, 2026

const SAMPLE_FACULTY: CapacityUserInput = {
  id: "emp-1",
  employeeCode: "PW-005",
  name: "Karan Mehta",
  role: SystemRole.FACULTY,
  designation: "Faculty — DSA / Python",
  dailyCapacityHours: 8,
  workingDays: [1, 2, 3, 4, 5],
  primaryCentreId: "ctr-blr",
  primaryCentreName: "IOI Bengaluru",
};

describe("Phase 8 — Drill-Down, Escalations & Self-Task Approval Rules", () => {
  it("excludes PENDING_APPROVAL and REJECTED tasks from official utilization & drill-down hours", () => {
    const workingDaysSet = new Set([1, 2, 3, 4, 5]);
    const tasks: CapacityTaskInput[] = [
      {
        assigneeId: "emp-1",
        assigneeIds: ["emp-1"],
        estimatedHours: 20,
        startDate: WEEK_START,
        dueDate: WEEK_END,
        status: TaskStatus.IN_PROGRESS,
        approvalStatus: TaskApprovalStatus.APPROVED,
      },
      {
        assigneeId: "emp-1",
        assigneeIds: ["emp-1"],
        estimatedHours: 12,
        startDate: WEEK_START,
        dueDate: WEEK_END,
        status: TaskStatus.TODO,
        approvalStatus: TaskApprovalStatus.PENDING_APPROVAL,
      },
      {
        assigneeId: "emp-1",
        assigneeIds: ["emp-1"],
        estimatedHours: 8,
        startDate: WEEK_START,
        dueDate: WEEK_END,
        status: TaskStatus.TODO,
        approvalStatus: TaskApprovalStatus.REJECTED,
      },
    ];

    const cap = calculateUserCapacity({
      user: SAMPLE_FACULTY,
      rangeStart: WEEK_START,
      rangeEnd: WEEK_END,
      holidays: [],
      leaves: [],
      tasks,
      timesheets: [],
    });

    expect(cap.availableHours).toBe(40);
    expect(cap.plannedHours).toBe(20);
    expect(cap.plannedUtilizationPct).toBe(50);

    const contributions = tasks.map((task) =>
      computeTaskPeriodHours({
        task,
        userId: "emp-1",
        rangeStart: WEEK_START,
        rangeEnd: WEEK_END,
        workingDaysSet,
      })
    );
    expect(contributions).toEqual([20, 0, 0]);
  });

  it("triggers Level-2 escalation only for Director/HOD HIGH/CRITICAL tasks due within 24h assigned to others", () => {
    const start = new Date(Date.UTC(2026, 11, 1));
    const sameDayDue = new Date(Date.UTC(2026, 11, 1));
    const oneDayDue = new Date(Date.UTC(2026, 11, 2));
    const threeDayDue = new Date(Date.UTC(2026, 11, 4));

    expect(
      isCritical24HourAssignment({
        actorRole: SystemRole.DIRECTOR,
        priority: TaskPriority.HIGH,
        startDate: start,
        dueDate: sameDayDue,
        isSelfAssigned: false,
        hasAssignees: true,
        referenceDate: start,
      })
    ).toBe(true);

    expect(
      isCritical24HourAssignment({
        actorRole: SystemRole.HOD,
        priority: TaskPriority.CRITICAL,
        startDate: start,
        dueDate: oneDayDue,
        isSelfAssigned: false,
        hasAssignees: true,
        referenceDate: start,
      })
    ).toBe(true);

    // > 24h window should NOT trigger
    expect(
      isCritical24HourAssignment({
        actorRole: SystemRole.DIRECTOR,
        priority: TaskPriority.HIGH,
        startDate: start,
        dueDate: threeDayDue,
        isSelfAssigned: false,
        hasAssignees: true,
        referenceDate: start,
      })
    ).toBe(false);

    // MEDIUM priority or self-assigned or FACULTY should NOT trigger
    expect(
      isCritical24HourAssignment({
        actorRole: SystemRole.DIRECTOR,
        priority: TaskPriority.MEDIUM,
        startDate: start,
        dueDate: sameDayDue,
        isSelfAssigned: false,
        hasAssignees: true,
        referenceDate: start,
      })
    ).toBe(false);

    expect(
      isCritical24HourAssignment({
        actorRole: SystemRole.HOD,
        priority: TaskPriority.CRITICAL,
        startDate: start,
        dueDate: sameDayDue,
        isSelfAssigned: true,
        hasAssignees: true,
        referenceDate: start,
      })
    ).toBe(false);
  });

  it("routes Level-2 escalations upward to manager.managerId or falls back to Academic Heads", () => {
    expect(
      resolveUpwardEscalationRecipientIds({
        actorUserId: "hod-1",
        actorManagerId: "dir-1",
        academicHeadUserIds: ["head-1", "head-2"],
      })
    ).toEqual(["dir-1"]);

    expect(
      resolveUpwardEscalationRecipientIds({
        actorUserId: "dir-top",
        actorManagerId: null,
        academicHeadUserIds: ["head-1", "head-2"],
      })
    ).toEqual(["head-1", "head-2"]);

    expect(
      formatLevel2EscalationMessage({
        managerName: "Rohan Kapoor",
        taskTitle: "Urgent Server Hotfix",
        juniorNames: ["Aarav Verma"],
        justification: "Client production outage",
      })
    ).toBe(
      "Rohan Kapoor assigned a critical 24-hour task 'Urgent Server Hotfix' to Aarav Verma. Reason: Client production outage"
    );
  });
});
