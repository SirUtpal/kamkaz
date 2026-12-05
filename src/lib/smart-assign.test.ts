import { describe, expect, it } from "vitest";
import { SystemRole, TaskStatus } from "@prisma/client";
import {
  rankAssigneesForTask,
  type SmartAssignCandidateInput,
} from "./smart-assign";

const WEEK_START = new Date(Date.UTC(2026, 10, 23));
const WEEK_END = new Date(Date.UTC(2026, 10, 27));
const REF_DATE = new Date(Date.UTC(2026, 10, 27));

function makeCandidate(
  overrides: Partial<SmartAssignCandidateInput["user"]> & { id: string; employeeCode: string; name: string },
  skills: SmartAssignCandidateInput["skills"] = [],
  tasks: SmartAssignCandidateInput["tasks"] = []
): SmartAssignCandidateInput {
  return {
    user: {
      role: SystemRole.FACULTY,
      designation: "Engineer",
      dailyCapacityHours: 8,
      workingDays: [1, 2, 3, 4, 5],
      primaryCentreId: "ctr-blr",
      primaryCentreName: "Bengaluru",
      ...overrides,
    },
    skills,
    holidays: [],
    leaves: [],
    tasks,
    timesheets: [],
  };
}

describe("rankAssigneesForTask", () => {
  it("ranks high-skill + high-availability candidate above overloaded or low-skill candidates", () => {
    const ideal = makeCandidate(
      { id: "u-ideal", employeeCode: "PW-010", name: "Ideal Engineer" },
      [{ skillId: "ts", skillName: "TypeScript", proficiency: 5 }],
      [
        {
          assigneeId: "u-ideal",
          estimatedHours: 10,
          startDate: WEEK_START,
          dueDate: WEEK_END,
          status: TaskStatus.IN_PROGRESS,
        },
      ]
    );

    const overloaded = makeCandidate(
      { id: "u-over", employeeCode: "PW-011", name: "Overloaded Engineer" },
      [{ skillId: "ts", skillName: "TypeScript", proficiency: 5 }],
      [
        {
          assigneeId: "u-over",
          estimatedHours: 42, // already > 100% of 40h
          startDate: WEEK_START,
          dueDate: WEEK_END,
          status: TaskStatus.IN_PROGRESS,
        },
      ]
    );

    const lowSkill = makeCandidate(
      { id: "u-low", employeeCode: "PW-012", name: "Junior Engineer" },
      [{ skillId: "ts", skillName: "TypeScript", proficiency: 1 }],
      []
    );

    const ranked = rankAssigneesForTask({
      candidates: [overloaded, lowSkill, ideal],
      task: {
        estimatedHours: 12,
        startDate: WEEK_START,
        dueDate: WEEK_END,
        requiredSkills: [{ skillId: "ts", skillName: "TypeScript", minProficiency: 4 }],
        referenceDate: REF_DATE,
      },
    });

    expect(ranked[0].userId).toBe("u-ideal");
    expect(ranked[0].compositeScore).toBeGreaterThan(ranked[1].compositeScore);
    expect(ranked[0].reasons.some((r) => r.includes("5/5 in TypeScript"))).toBe(true);
    expect(overloaded.user.id).toBe("u-over");
    const overEntry = ranked.find((r) => r.userId === "u-over")!;
    expect(overEntry.capacityScore).toBe(0);
    expect(overEntry.reasons.some((r) => r.includes("Overloaded"))).toBe(true);
  });

  it("applies overdue risk penalty and emits explanation for candidates with overdue tasks", () => {
    const clean = makeCandidate(
      { id: "u-clean", employeeCode: "PW-020", name: "Clean Candidate" },
      [{ skillId: "db", skillName: "PostgreSQL", proficiency: 4 }],
      []
    );

    const hasOverdue = makeCandidate(
      { id: "u-late", employeeCode: "PW-021", name: "Late Candidate" },
      [{ skillId: "db", skillName: "PostgreSQL", proficiency: 4 }],
      [
        {
          assigneeId: "u-late",
          estimatedHours: 8,
          startDate: new Date(Date.UTC(2026, 10, 9)),
          dueDate: new Date(Date.UTC(2026, 10, 16)), // overdue vs 2026-11-27
          status: TaskStatus.BLOCKED,
        },
      ]
    );

    const ranked = rankAssigneesForTask({
      candidates: [hasOverdue, clean],
      task: {
        estimatedHours: 8,
        startDate: WEEK_START,
        dueDate: WEEK_END,
        requiredSkills: [{ skillId: "db", skillName: "PostgreSQL", minProficiency: 3 }],
        referenceDate: REF_DATE,
      },
    });

    expect(ranked[0].userId).toBe("u-clean");
    const lateEntry = ranked.find((r) => r.userId === "u-late")!;
    expect(lateEntry.overdueTaskCount).toBe(1);
    expect(lateEntry.overdueRiskScore).toBeGreaterThan(0);
    expect(lateEntry.compositeScore).toBeLessThan(ranked[0].compositeScore);
    expect(lateEntry.reasons.some((r) => r.includes("1 overdue task"))).toBe(true);
  });

  it("handles zero required skills with neutral 70/100 skill score and clamps composite 0-100", () => {
    const candidate = makeCandidate(
      { id: "u-1", employeeCode: "PW-030", name: "Generalist" },
      [],
      []
    );

    const heavilyOverloaded = makeCandidate(
      { id: "u-2", employeeCode: "PW-031", name: "Swamped" },
      [],
      [
        {
          assigneeId: "u-2",
          estimatedHours: 80,
          startDate: WEEK_START,
          dueDate: WEEK_END,
          status: TaskStatus.IN_PROGRESS,
        },
        {
          assigneeId: "u-2",
          estimatedHours: 10,
          startDate: new Date(Date.UTC(2026, 10, 2)),
          dueDate: new Date(Date.UTC(2026, 10, 10)),
          status: TaskStatus.TODO,
        },
        {
          assigneeId: "u-2",
          estimatedHours: 10,
          startDate: new Date(Date.UTC(2026, 10, 3)),
          dueDate: new Date(Date.UTC(2026, 10, 11)),
          status: TaskStatus.BLOCKED,
        },
        {
          assigneeId: "u-2",
          estimatedHours: 10,
          startDate: new Date(Date.UTC(2026, 10, 4)),
          dueDate: new Date(Date.UTC(2026, 10, 12)),
          status: TaskStatus.IN_REVIEW,
        },
      ]
    );

    const ranked = rankAssigneesForTask({
      candidates: [heavilyOverloaded, candidate],
      task: {
        estimatedHours: 8,
        startDate: WEEK_START,
        dueDate: WEEK_END,
        requiredSkills: [],
        referenceDate: REF_DATE,
      },
    });

    expect(ranked[0].skillScore).toBe(70);
    expect(ranked[0].compositeScore).toBeGreaterThanOrEqual(0);
    expect(ranked[0].compositeScore).toBeLessThanOrEqual(100);
    expect(ranked[1].compositeScore).toBeGreaterThanOrEqual(0);
    expect(ranked[1].compositeScore).toBeLessThanOrEqual(100);
  });
});
