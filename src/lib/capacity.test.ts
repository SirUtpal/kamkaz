import { describe, expect, it } from "vitest";
import {
  LeaveStatus,
  SystemRole,
  TaskStatus,
  TimesheetStatus,
} from "@prisma/client";
import {
  buildOrgCapacityTree,
  calculateUserCapacity,
  type CapacityTaskInput,
  type CapacityUserInput,
} from "./capacity";

const BASE_USER: CapacityUserInput = {
  id: "u1",
  employeeCode: "PW-101",
  name: "Test Faculty",
  role: SystemRole.FACULTY,
  designation: "Engineer",
  dailyCapacityHours: 8.0,
  workingDays: [1, 2, 3, 4, 5],
  primaryCentreId: "ctr-blr",
  primaryCentreName: "Bengaluru",
};

const WEEK_START = new Date(Date.UTC(2026, 10, 23)); // Mon 2026-11-23
const WEEK_END = new Date(Date.UTC(2026, 10, 27)); // Fri 2026-11-27

describe("calculateUserCapacity", () => {
  it("computes standard 5-day 40h week vs custom 7.5h/day (37.5h) schedule", () => {
    const std40 = calculateUserCapacity({
      user: BASE_USER,
      rangeStart: WEEK_START,
      rangeEnd: WEEK_END,
      holidays: [],
      leaves: [],
      tasks: [],
      timesheets: [],
    });
    expect(std40.workingDaysCount).toBe(5);
    expect(std40.standardHours).toBe(40);
    expect(std40.availableHours).toBe(40);
    expect(std40.band).toBe("UNDER_UTILIZED");

    const custom75 = calculateUserCapacity({
      user: { ...BASE_USER, dailyCapacityHours: 7.5 },
      rangeStart: WEEK_START,
      rangeEnd: WEEK_END,
      holidays: [],
      leaves: [],
      tasks: [],
      timesheets: [],
    });
    expect(custom75.standardHours).toBe(37.5);
    expect(custom75.availableHours).toBe(37.5);
  });

  it("deducts org-wide and matching centre holidays, ignoring other centres", () => {
    const result = calculateUserCapacity({
      user: BASE_USER,
      rangeStart: WEEK_START,
      rangeEnd: WEEK_END,
      holidays: [
        { date: new Date(Date.UTC(2026, 10, 24)), orgUnitId: null }, // Tue org-wide
        { date: new Date(Date.UTC(2026, 10, 25)), orgUnitId: "ctr-blr" }, // Wed matching centre
        { date: new Date(Date.UTC(2026, 10, 26)), orgUnitId: "ctr-noi" }, // Thu other centre (ignored)
      ],
      leaves: [],
      tasks: [],
      timesheets: [],
    });

    expect(result.holidayHours).toBe(16);
    expect(result.availableHours).toBe(24);
  });

  it("deducts full-day and half-day APPROVED leaves, ignoring PENDING/REJECTED and holidays", () => {
    const result = calculateUserCapacity({
      user: BASE_USER,
      rangeStart: WEEK_START,
      rangeEnd: WEEK_END,
      holidays: [{ date: new Date(Date.UTC(2026, 10, 23)), orgUnitId: null }], // Mon holiday
      leaves: [
        // Covers Mon (holiday - not double deducted) and Tue (8h)
        {
          userId: "u1",
          startDate: new Date(Date.UTC(2026, 10, 23)),
          endDate: new Date(Date.UTC(2026, 10, 24)),
          hoursPerDay: 8,
          status: LeaveStatus.APPROVED,
        },
        // Half-day Wed (4h)
        {
          userId: "u1",
          startDate: new Date(Date.UTC(2026, 10, 25)),
          endDate: new Date(Date.UTC(2026, 10, 25)),
          hoursPerDay: 4,
          status: LeaveStatus.APPROVED,
        },
        // Pending & Rejected must NOT be deducted
        {
          userId: "u1",
          startDate: new Date(Date.UTC(2026, 10, 26)),
          endDate: new Date(Date.UTC(2026, 10, 26)),
          hoursPerDay: 8,
          status: LeaveStatus.PENDING,
        },
        {
          userId: "u1",
          startDate: new Date(Date.UTC(2026, 10, 27)),
          endDate: new Date(Date.UTC(2026, 10, 27)),
          hoursPerDay: 8,
          status: LeaveStatus.REJECTED,
        },
      ],
      tasks: [],
      timesheets: [],
    });

    expect(result.holidayHours).toBe(8);
    expect(result.approvedLeaveHours).toBe(12); // Tue 8h + Wed 4h
    expect(result.availableHours).toBe(20);
  });

  it("classifies UNDER_UTILIZED, OPTIMAL, and OVERLOADED utilization bands and pro-rates tasks", () => {
    // 20h planned vs 40h available = 50% -> UNDER_UTILIZED
    const under = calculateUserCapacity({
      user: BASE_USER,
      rangeStart: WEEK_START,
      rangeEnd: WEEK_END,
      holidays: [],
      leaves: [],
      tasks: [
        {
          assigneeId: "u1",
          estimatedHours: 40, // spans 2 weeks (10 working days) -> 20h in this week
          startDate: WEEK_START,
          dueDate: new Date(Date.UTC(2026, 11, 4)),
          status: TaskStatus.IN_PROGRESS,
        },
      ],
      timesheets: [
        {
          userId: "u1",
          workDate: WEEK_START,
          hoursLogged: 6,
          status: TimesheetStatus.APPROVED,
        },
        {
          userId: "u1",
          workDate: WEEK_END,
          hoursLogged: 4,
          status: TimesheetStatus.SUBMITTED, // not approved -> ignored for actualHours
        },
      ],
    });
    expect(under.plannedHours).toBe(20);
    expect(under.actualHours).toBe(6);
    expect(under.plannedUtilizationPct).toBe(50);
    expect(under.band).toBe("UNDER_UTILIZED");

    // 34h planned vs 40h available = 85% -> OPTIMAL
    const optimal = calculateUserCapacity({
      user: BASE_USER,
      rangeStart: WEEK_START,
      rangeEnd: WEEK_END,
      holidays: [],
      leaves: [],
      tasks: [
        {
          assigneeId: "u1",
          estimatedHours: 34,
          startDate: WEEK_START,
          dueDate: WEEK_END,
          status: TaskStatus.TODO,
        },
      ],
      timesheets: [],
    });
    expect(optimal.plannedUtilizationPct).toBe(85);
    expect(optimal.band).toBe("OPTIMAL");

    // 44h planned vs 40h available = 110% -> OVERLOADED
    const overloaded = calculateUserCapacity({
      user: BASE_USER,
      rangeStart: WEEK_START,
      rangeEnd: WEEK_END,
      holidays: [],
      leaves: [],
      tasks: [
        {
          assigneeId: "u1",
          estimatedHours: 44,
          startDate: WEEK_START,
          dueDate: WEEK_END,
          status: TaskStatus.IN_PROGRESS,
        },
      ],
      timesheets: [],
    });
    expect(overloaded.plannedUtilizationPct).toBe(110);
    expect(overloaded.band).toBe("OVERLOADED");
  });

  it("rolls up matrix split allocations (60% / 40%) without double counting in parent unit", () => {
    const u1Cap = calculateUserCapacity({
      user: BASE_USER,
      rangeStart: WEEK_START,
      rangeEnd: WEEK_END,
      holidays: [],
      leaves: [],
      tasks: [
        {
          assigneeId: "u1",
          estimatedHours: 40,
          startDate: WEEK_START,
          dueDate: WEEK_END,
          status: TaskStatus.IN_PROGRESS,
        },
      ],
      timesheets: [],
    });

    const userCapacities = new Map([["u1", u1Cap]]);

    const { roots, membersByUnitId } = buildOrgCapacityTree({
      units: [
        {
          id: "dept",
          code: "DEPT-ENG",
          name: "Engineering",
          type: "DEPARTMENT",
          description: null,
          parentId: null,
          leadId: null,
          leadName: null,
        },
        {
          id: "team-a",
          code: "TEAM-A",
          name: "Team A",
          type: "TEAM",
          description: null,
          parentId: "dept",
          leadId: null,
          leadName: null,
        },
        {
          id: "team-b",
          code: "TEAM-B",
          name: "Team B",
          type: "TEAM",
          description: null,
          parentId: "dept",
          leadId: null,
          leadName: null,
        },
      ],
      memberships: [
        { userId: "u1", orgUnitId: "team-a", allocationPercent: 60 },
        { userId: "u1", orgUnitId: "team-b", allocationPercent: 40 },
      ],
      userCapacities,
    });

    const dept = roots[0];
    const teamA = dept.children.find((c) => c.id === "team-a")!;
    const teamB = dept.children.find((c) => c.id === "team-b")!;

    expect(teamA.availableHours).toBe(24);
    expect(teamA.plannedHours).toBe(24);
    expect(teamB.availableHours).toBe(16);
    expect(teamB.plannedHours).toBe(16);

    // Parent Engineering sums 60% + 40% = 100% (40h, NOT 80h)
    expect(dept.headcount).toBe(1);
    expect(dept.availableHours).toBe(40);
    expect(dept.plannedHours).toBe(40);
    expect(membersByUnitId.get("team-a")?.[0].allocationPercent).toBe(60);
    expect(membersByUnitId.get("dept")?.[0].allocationPercent).toBe(100);
  });

  it("splits estimatedHours evenly across multiple assignees on a shared task", () => {
    const u2: CapacityUserInput = {
      ...BASE_USER,
      id: "u2",
      employeeCode: "PW-002",
      name: "Second Faculty",
    };
    const u3: CapacityUserInput = {
      ...BASE_USER,
      id: "u3",
      employeeCode: "PW-003",
      name: "Third Faculty",
    };

    const sharedTasks: CapacityTaskInput[] = [
      {
        assigneeId: "u1",
        assigneeIds: ["u1", "u2"],
        estimatedHours: 20,
        startDate: WEEK_START,
        dueDate: WEEK_END,
        status: TaskStatus.IN_PROGRESS,
      },
      {
        assigneeId: "u1",
        assigneeIds: ["u1", "u2", "u3"],
        estimatedHours: 12,
        startDate: WEEK_START,
        dueDate: WEEK_END,
        status: TaskStatus.TODO,
      },
    ];

    const c1 = calculateUserCapacity({
      user: BASE_USER,
      rangeStart: WEEK_START,
      rangeEnd: WEEK_END,
      holidays: [],
      leaves: [],
      tasks: sharedTasks,
      timesheets: [],
    });
    const c2 = calculateUserCapacity({
      user: u2,
      rangeStart: WEEK_START,
      rangeEnd: WEEK_END,
      holidays: [],
      leaves: [],
      tasks: sharedTasks,
      timesheets: [],
    });
    const c3 = calculateUserCapacity({
      user: u3,
      rangeStart: WEEK_START,
      rangeEnd: WEEK_END,
      holidays: [],
      leaves: [],
      tasks: sharedTasks,
      timesheets: [],
    });

    // u1 & u2 each get 20/2 + 12/3 = 14h (35%); u3 gets 12/3 = 4h (10%)
    expect(c1.plannedHours).toBe(14);
    expect(c1.plannedUtilizationPct).toBe(35);
    expect(c2.plannedHours).toBe(14);
    expect(c2.plannedUtilizationPct).toBe(35);
    expect(c3.plannedHours).toBe(4);
    expect(c3.plannedUtilizationPct).toBe(10);
  });

  it("reports uncapped overload percentages above 100% (e.g. 125% planned and 160% actual)", () => {
    const cap = calculateUserCapacity({
      user: BASE_USER,
      rangeStart: WEEK_START,
      rangeEnd: WEEK_END,
      holidays: [],
      leaves: [],
      tasks: [
        {
          assigneeId: "u1",
          estimatedHours: 50, // 50 / 40 = 125%
          startDate: WEEK_START,
          dueDate: WEEK_END,
          status: TaskStatus.IN_PROGRESS,
        },
      ],
      timesheets: [
        {
          userId: "u1",
          workDate: WEEK_START,
          hoursLogged: 64, // 64 / 40 = 160%
          status: TimesheetStatus.APPROVED,
        },
      ],
    });

    expect(cap.availableHours).toBe(40);
    expect(cap.plannedHours).toBe(50);
    expect(cap.plannedUtilizationPct).toBe(125);
    expect(cap.actualHours).toBe(64);
    expect(cap.actualUtilizationPct).toBe(160);
    expect(cap.band).toBe("OVERLOADED");

    const tree = buildOrgCapacityTree({
      units: [
        {
          id: "unit-1",
          code: "UNIT-1",
          name: "Test Vertical",
          type: "VERTICAL",
          description: null,
          parentId: null,
          leadId: null,
          leadName: null,
        },
      ],
      memberships: [
        { userId: "u1", orgUnitId: "unit-1", allocationPercent: 100 },
      ],
      userCapacities: new Map([["u1", cap]]),
    });

    expect(tree.roots[0].plannedUtilizationPct).toBe(125);
    expect(tree.roots[0].actualUtilizationPct).toBe(160);
    expect(tree.roots[0].band).toBe("OVERLOADED");
  });
});
