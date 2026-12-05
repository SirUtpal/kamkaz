import { describe, expect, it } from "vitest";
import { SystemRole, TaskType } from "@prisma/client";
import {
  evaluateAcademicCoordinatorSameDayClass,
  formatSameDayCriticalMessage,
  isSameDayDeadline,
  resolveSameDayEscalationTargets,
  type EscalationUserNode,
} from "./task-escalation";

const ACADEMIC_HEAD: EscalationUserNode = {
  id: "u-head",
  employeeCode: "PW-001",
  name: "Dr. Arvind Kulkarni",
  systemRole: SystemRole.ACADEMIC_HEAD,
  designation: "Academic Head",
  managerId: null,
  primaryCentreId: null,
};

const DIRECTOR_LKO: EscalationUserNode = {
  id: "u-dir-lko",
  employeeCode: "PW-002",
  name: "Director — IOI Lucknow",
  systemRole: SystemRole.DIRECTOR,
  designation: "Centre Director — IOI Lucknow",
  managerId: "u-head",
  primaryCentreId: "ctr-lko",
};

const HOD_LKO: EscalationUserNode = {
  id: "u-hod-lko",
  employeeCode: "PW-003",
  name: "HOD — IOI Lucknow",
  systemRole: SystemRole.HOD,
  designation: "HOD — IOI Lucknow",
  managerId: "u-dir-lko",
  primaryCentreId: "ctr-lko",
};

const COORD_LKO: EscalationUserNode = {
  id: "u-coord-lko",
  employeeCode: "PW-004",
  name: "Academic Coordinator — IOI Lucknow",
  systemRole: SystemRole.ACADEMIC_COORDINATOR,
  designation: "Academic Coordinator — IOI Lucknow",
  managerId: "u-dir-lko",
  primaryCentreId: "ctr-lko",
};

const FACULTY_PY_LKO: EscalationUserNode = {
  id: "u-fac-py",
  employeeCode: "PW-010",
  name: "Python Faculty — IOI Lucknow",
  systemRole: SystemRole.FACULTY,
  designation: "Faculty — Python",
  managerId: "u-hod-lko",
  primaryCentreId: "ctr-lko",
};

const PW_SKILLS_FACULTY_LKO: EscalationUserNode = {
  id: "u-fac-pws",
  employeeCode: "PW-015",
  name: "PW Skills Mentor — IOI Lucknow",
  systemRole: SystemRole.FACULTY,
  designation: "PW Skills Team Member",
  managerId: "u-dir-lko",
  primaryCentreId: "ctr-lko",
};

const ALL_USERS: EscalationUserNode[] = [
  ACADEMIC_HEAD,
  DIRECTOR_LKO,
  HOD_LKO,
  COORD_LKO,
  FACULTY_PY_LKO,
  PW_SKILLS_FACULTY_LKO,
];

describe("Phase 11 — Same-Day Critical Detection & Upward Escalation", () => {
  it("detects same-day deadlines matching startDate or referenceDate and excludes future deadlines", () => {
    const today = new Date(Date.UTC(2026, 11, 2));
    const yesterday = new Date(Date.UTC(2026, 11, 1));
    const tomorrow = new Date(Date.UTC(2026, 11, 3));

    expect(
      isSameDayDeadline({
        startDate: today,
        dueDate: today,
        referenceDate: today,
      })
    ).toBe(true);

    expect(
      isSameDayDeadline({
        startDate: yesterday,
        dueDate: today,
        referenceDate: today,
      })
    ).toBe(true);

    expect(
      isSameDayDeadline({
        startDate: today,
        dueDate: tomorrow,
        referenceDate: today,
      })
    ).toBe(false);
  });

  it("notifies Centre Director one level up when HOD assigns same-day paper-creation task to Faculty", () => {
    const coordEval = evaluateAcademicCoordinatorSameDayClass({
      creator: HOD_LKO,
      taskType: TaskType.QUESTION_PAPER,
      isSameDay: true,
      assignees: [FACULTY_PY_LKO],
      activeUsers: ALL_USERS,
    });
    expect(coordEval.requiresHodApproval).toBe(false);
    expect(coordEval.hodApprover).toBeNull();

    const targets = resolveSameDayEscalationTargets({
      creator: HOD_LKO,
      taskType: TaskType.QUESTION_PAPER,
      assignees: [FACULTY_PY_LKO],
      activeUsers: ALL_USERS,
      hodApprover: null,
    });
    expect(targets.map((t) => t.id)).toEqual([DIRECTOR_LKO.id]);

    const message = formatSameDayCriticalMessage({
      creatorName: HOD_LKO.name,
      taskTitle: "DSA Midterm Question Paper",
      taskType: TaskType.QUESTION_PAPER,
      assigneeNames: [FACULTY_PY_LKO.name],
      dueIso: "2026-12-02",
    });
    expect(message).toContain("HOD — IOI Lucknow");
    expect(message).toContain("Python Faculty — IOI Lucknow");
    expect(message).toContain("CRITICAL");
  });

  it("enforces HOD approval and notifies Centre Director when Academic Coordinator schedules a same-day class", () => {
    const coordEval = evaluateAcademicCoordinatorSameDayClass({
      creator: COORD_LKO,
      taskType: TaskType.TEACHING,
      isSameDay: true,
      assignees: [PW_SKILLS_FACULTY_LKO],
      activeUsers: ALL_USERS,
    });
    expect(coordEval.requiresHodApproval).toBe(true);
    expect(coordEval.hodApprover?.id).toBe(HOD_LKO.id);

    const targets = resolveSameDayEscalationTargets({
      creator: COORD_LKO,
      taskType: TaskType.TEACHING,
      assignees: [PW_SKILLS_FACULTY_LKO],
      activeUsers: ALL_USERS,
      hodApprover: coordEval.hodApprover,
    });
    expect(targets.map((t) => t.id)).toEqual([DIRECTOR_LKO.id]);

    // Non-class same-day task by coordinator does NOT force special HOD class rule
    const nonClassEval = evaluateAcademicCoordinatorSameDayClass({
      creator: COORD_LKO,
      taskType: TaskType.INVIGILATION,
      isSameDay: true,
      assignees: [FACULTY_PY_LKO],
      activeUsers: ALL_USERS,
    });
    expect(nonClassEval.requiresHodApproval).toBe(false);

    // Director same-day task notifies Academic Head one level higher
    const dirTargets = resolveSameDayEscalationTargets({
      creator: DIRECTOR_LKO,
      taskType: TaskType.TEACHING,
      assignees: [HOD_LKO],
      activeUsers: ALL_USERS,
    });
    expect(dirTargets.map((t) => t.id)).toEqual([ACADEMIC_HEAD.id]);

    // Academic Head does not self-notify when no peer Academic Head exists
    const headTargets = resolveSameDayEscalationTargets({
      creator: ACADEMIC_HEAD,
      taskType: TaskType.TEACHING,
      assignees: [DIRECTOR_LKO],
      activeUsers: ALL_USERS,
    });
    expect(headTargets).toEqual([]);
  });
});
