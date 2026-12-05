import { describe, expect, it } from "vitest";
import {
  OrgUnitType,
  SystemRole,
  TaskApprovalStatus,
  TaskPriority,
  TaskStatus,
  TaskType,
} from "@prisma/client";
import {
  parseNaturalLanguageTask,
  type NLOrgUnitOption,
  type NLSkillOption,
} from "./nl-task-assign";
import { rankAssigneesForTask } from "./smart-assign";

const SKILLS: NLSkillOption[] = [
  { id: "sk-dsa", name: "DSA", category: "Academics" },
  { id: "sk-py", name: "Python", category: "Academics" },
  { id: "sk-fsd", name: "Full Stack Development", category: "Academics" },
  { id: "sk-da", name: "Data Analytics", category: "Academics" },
  { id: "sk-tp", name: "Teaching & Pedagogy", category: "Academics" },
];

const ORG_UNITS: NLOrgUnitOption[] = [
  {
    id: "ctr-lko",
    code: "CTR-LKO",
    name: "IOI Lucknow",
    type: OrgUnitType.CENTRE,
  },
  {
    id: "unit-lko-btech",
    code: "UNIT-LKO-BTECH",
    name: "B.Tech Academics — IOI Lucknow",
    type: OrgUnitType.VERTICAL,
    parentId: "ctr-lko",
  },
  {
    id: "ctr-blr",
    code: "CTR-BLR",
    name: "IOI Bengaluru",
    type: OrgUnitType.CENTRE,
  },
  {
    id: "unit-blr-btech",
    code: "UNIT-BLR-BTECH",
    name: "B.Tech Academics — IOI Bengaluru",
    type: OrgUnitType.VERTICAL,
    parentId: "ctr-blr",
  },
];

describe("Phase 13 — Natural-Language Task Extraction & Assignee Ranking", () => {
  it("extracts hours, same-day CRITICAL flag, taskType, centre/vertical, and strong skills", () => {
    const refDate = new Date(Date.UTC(2026, 11, 2)); // Wed Dec 2, 2026
    const parsed = parseNaturalLanguageTask({
      prompt:
        "Assign a 6-hour DSA mock test paper review due today to someone strong in DSA and Python at IOI Lucknow",
      referenceDate: refDate,
      skills: SKILLS,
      orgUnits: ORG_UNITS,
    });

    expect(parsed.title.toLowerCase()).toContain("dsa mock test paper review");
    expect(parsed.estimatedHours).toBe(6);
    expect(parsed.startDate).toBe("2026-12-02");
    expect(parsed.dueDate).toBe("2026-12-02");
    expect(parsed.isSameDay).toBe(true);
    expect(parsed.priority).toBe(TaskPriority.CRITICAL);
    expect(parsed.taskType).toBe(TaskType.QUESTION_PAPER);
    expect(parsed.orgUnitId).toBe("unit-lko-btech");

    const skillNames = parsed.requiredSkills.map((s) => s.skillName);
    expect(skillNames).toContain("DSA");
    expect(skillNames).toContain("Python");
    expect(parsed.requiredSkills.every((s) => s.minProficiency === 4)).toBe(
      true
    );
  });

  it("parses relative weekday deadlines, non-critical priority, and suggests unseeded skill terms", () => {
    const refDate = new Date(Date.UTC(2026, 11, 2)); // Wed Dec 2, 2026
    const parsed = parseNaturalLanguageTask({
      prompt:
        "Need a 10-hour Full Stack workshop prep due next Friday with React and SQL skills at IOI Bengaluru",
      referenceDate: refDate,
      skills: SKILLS,
      orgUnits: ORG_UNITS,
    });

    expect(parsed.estimatedHours).toBe(10);
    expect(parsed.startDate).toBe("2026-12-02");
    expect(parsed.dueDate).toBe("2026-12-04"); // upcoming Friday
    expect(parsed.isSameDay).toBe(false);
    expect(parsed.priority).toBe(TaskPriority.MEDIUM);
    expect(parsed.taskType).toBe(TaskType.TEACHING);
    expect(parsed.orgUnitId).toBe("unit-blr-btech");
    expect(parsed.requiredSkills.map((s) => s.skillName)).toContain(
      "Full Stack Development"
    );
    expect(parsed.suggestedNewSkills).toContain("React");
    expect(parsed.suggestedNewSkills).toContain("SQL");
  });

  it("integrates NL-extracted fields with rankAssigneesForTask to rank best-fit available members #1", () => {
    const refDate = new Date(Date.UTC(2026, 11, 2));
    const parsed = parseNaturalLanguageTask({
      prompt:
        "Assign a 6-hour DSA mock test paper review due today to someone strong in DSA and Python at IOI Lucknow",
      referenceDate: refDate,
      skills: SKILLS,
      orgUnits: ORG_UNITS,
    });

    const start = new Date(`${parsed.startDate}T00:00:00.000Z`);
    const due = new Date(`${parsed.dueDate}T00:00:00.000Z`);

    const ranked = rankAssigneesForTask({
      task: {
        estimatedHours: parsed.estimatedHours,
        startDate: start,
        dueDate: due,
        requiredSkills: parsed.requiredSkills,
        referenceDate: refDate,
      },
      candidates: [
        {
          user: {
            id: "u-overloaded",
            employeeCode: "PW-099",
            name: "Busy Member",
            role: SystemRole.FACULTY,
            designation: "Faculty",
            dailyCapacityHours: 8,
            workingDays: [1, 2, 3, 4, 5],
            primaryCentreId: "ctr-lko",
            primaryCentreName: "IOI Lucknow",
          },
          skills: [{ skillId: "sk-py", skillName: "Python", proficiency: 3 }],
          holidays: [],
          leaves: [],
          tasks: [
            {
              assigneeId: "u-overloaded",
              assigneeIds: ["u-overloaded"],
              estimatedHours: 8,
              startDate: start,
              dueDate: due,
              status: TaskStatus.IN_PROGRESS,
              approvalStatus: TaskApprovalStatus.APPROVED,
            },
          ],
          timesheets: [],
        },
        {
          user: {
            id: "u-best-fit",
            employeeCode: "PW-012",
            name: "DSA & Python Mentor",
            role: SystemRole.FACULTY,
            designation: "Faculty — DSA",
            dailyCapacityHours: 8,
            workingDays: [1, 2, 3, 4, 5],
            primaryCentreId: "ctr-lko",
            primaryCentreName: "IOI Lucknow",
          },
          skills: [
            { skillId: "sk-dsa", skillName: "DSA", proficiency: 5 },
            { skillId: "sk-py", skillName: "Python", proficiency: 5 },
          ],
          holidays: [],
          leaves: [],
          tasks: [],
          timesheets: [],
        },
      ],
    });

    expect(ranked[0]?.employeeCode).toBe("PW-012");
    expect(ranked[0]?.compositeScore).toBeGreaterThan(
      ranked[1]?.compositeScore ?? 0
    );
  });
});
