import { describe, expect, it } from "vitest";
import {
  AlertSeverity,
  AlertType,
  SystemRole,
  TaskStatus,
} from "@prisma/client";
import {
  generateAlertCandidates,
  makeAlertDedupeKey,
  type AlertEvalTaskInput,
  type AlertEvalUserInput,
} from "./alerts";
import type { UserCapacityMetrics } from "./capacity";

const REF_DATE = new Date(Date.UTC(2026, 10, 27)); // 2026-11-27

function makeCap(
  userId: string,
  plannedPct: number,
  actualPct = 0
): UserCapacityMetrics {
  return {
    userId,
    employeeCode: "PW-005",
    name: "Karan Mehta",
    role: SystemRole.FACULTY,
    designation: "Engineer",
    primaryCentreId: null,
    primaryCentreName: null,
    managerId: null,
    managerName: null,
    dailyCapacityHours: 8,
    workingDaysCount: 5,
    standardHours: 40,
    holidayHours: 0,
    approvedLeaveHours: 0,
    deductionHours: 0,
    availableHours: 40,
    plannedHours: (40 * plannedPct) / 100,
    actualHours: (40 * actualPct) / 100,
    plannedUtilizationPct: plannedPct,
    actualUtilizationPct: actualPct,
    band:
      plannedPct > 95
        ? "OVERLOADED"
        : plannedPct >= 75
          ? "OPTIMAL"
          : "UNDER_UTILIZED",
  };
}

describe("generateAlertCandidates", () => {
  const users: AlertEvalUserInput[] = [
    {
      id: "u1",
      employeeCode: "PW-015",
      name: "Karan Mehta",
      managerId: "mgr-1",
      teamLeadIds: ["lead-1", "mgr-1"], // mgr-1 repeated to check recipient dedup
    },
    {
      id: "u2",
      employeeCode: "PW-025",
      name: "Saurabh Pandey",
      managerId: "lead-1",
      teamLeadIds: ["lead-1"],
    },
  ];

  it("triggers CRITICAL and WARNING OVERLOAD alerts and deduplicates existing unresolved alerts", () => {
    const capacities = new Map<string, UserCapacityMetrics>([
      ["u1", makeCap("u1", 125)], // > 110% -> CRITICAL
      ["u2", makeCap("u2", 102)], // 95-110% -> WARNING
    ]);

    const firstPass = generateAlertCandidates({
      referenceDate: REF_DATE,
      users,
      userCapacities: capacities,
      tasks: [],
      existingUnresolvedKeys: new Set(),
    });

    const u1Alerts = firstPass.filter((a) => a.affectedUserId === "u1");
    expect(u1Alerts).toHaveLength(2); // mgr-1 and lead-1
    expect(u1Alerts.every((a) => a.type === AlertType.OVERLOAD)).toBe(true);
    expect(u1Alerts.every((a) => a.severity === AlertSeverity.CRITICAL)).toBe(
      true
    );

    const u2Alerts = firstPass.filter((a) => a.affectedUserId === "u2");
    expect(u2Alerts).toHaveLength(1); // lead-1
    expect(u2Alerts[0].severity).toBe(AlertSeverity.WARNING);

    // Re-running with existing unresolved keys produces zero duplicates (idempotent)
    const existingKeys = new Set(firstPass.map(makeAlertDedupeKey));
    const secondPass = generateAlertCandidates({
      referenceDate: REF_DATE,
      users,
      userCapacities: capacities,
      tasks: [],
      existingUnresolvedKeys: existingKeys,
    });
    expect(secondPass).toHaveLength(0);
  });

  it("triggers TASK_OVERDUE and DEADLINE_RISK alerts based on due date and logged progress", () => {
    const tasks: AlertEvalTaskInput[] = [
      {
        id: "t-overdue",
        code: "IOI-1013",
        title: "Fix PgBouncer",
        status: TaskStatus.BLOCKED,
        estimatedHours: 10,
        dueDate: new Date(Date.UTC(2026, 10, 25)), // 2 days overdue
        assigneeId: "u2",
        creatorId: "lead-1",
        orgUnitLeadId: "lead-1",
        assigneeManagerId: "mgr-1",
        approvedLoggedHours: 4,
      },
      {
        id: "t-risk",
        code: "IOI-1020",
        title: "Due within 24h with low progress",
        status: TaskStatus.IN_PROGRESS,
        estimatedHours: 20,
        dueDate: new Date(Date.UTC(2026, 10, 28)), // +24h from REF_DATE
        assigneeId: "u1",
        creatorId: "lead-1",
        orgUnitLeadId: "lead-1",
        assigneeManagerId: "mgr-1",
        approvedLoggedHours: 4, // 20% < 50%
      },
      {
        id: "t-safe",
        code: "IOI-1021",
        title: "Due within 24h but 80% logged",
        status: TaskStatus.IN_PROGRESS,
        estimatedHours: 10,
        dueDate: new Date(Date.UTC(2026, 10, 28)),
        assigneeId: "u1",
        creatorId: "lead-1",
        orgUnitLeadId: "lead-1",
        assigneeManagerId: "mgr-1",
        approvedLoggedHours: 8, // 80% >= 50% -> safe
      },
    ];

    const alerts = generateAlertCandidates({
      referenceDate: REF_DATE,
      users: [],
      userCapacities: new Map(),
      tasks,
      existingUnresolvedKeys: new Set(),
    });

    const overdueAlerts = alerts.filter(
      (a) => a.type === AlertType.TASK_OVERDUE
    );
    expect(overdueAlerts.length).toBe(2); // lead-1 + mgr-1
    expect(overdueAlerts[0].severity).toBe(AlertSeverity.CRITICAL);

    const riskAlerts = alerts.filter((a) => a.type === AlertType.DEADLINE_RISK);
    expect(riskAlerts).toHaveLength(1); // lead-1 for t-risk only
    expect(riskAlerts[0].taskId).toBe("t-risk");
    expect(riskAlerts[0].severity).toBe(AlertSeverity.WARNING);
  });
});
