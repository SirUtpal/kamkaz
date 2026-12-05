import { describe, expect, it } from "vitest";
import { SystemRole, TaskApprovalStatus, TaskStatus } from "@prisma/client";
import { calculateUserCapacity, type CapacityUserInput } from "./capacity";
import {
  canAssignTarget,
  evaluateExternalAssignmentApproval,
  type AssignmentHierarchyNode,
} from "./task-assignment";

const NODES: Record<string, AssignmentHierarchyNode> = {
  head: {
    id: "head",
    name: "Academic Head",
    employeeCode: "PW-001",
    systemRole: SystemRole.ACADEMIC_HEAD,
    managerId: null,
    primaryCentreId: null,
  },
  dirLko: {
    id: "dir-lko",
    name: "Director — IOI Lucknow",
    employeeCode: "PW-002",
    systemRole: SystemRole.DIRECTOR,
    managerId: "head",
    primaryCentreId: "ctr-lko",
  },
  dirBlr: {
    id: "dir-blr",
    name: "Director — IOI Bangalore",
    employeeCode: "PW-015",
    systemRole: SystemRole.DIRECTOR,
    managerId: "head",
    primaryCentreId: "ctr-blr",
  },
  hodLko: {
    id: "hod-lko",
    name: "HOD — IOI Lucknow",
    employeeCode: "PW-003",
    systemRole: SystemRole.HOD,
    managerId: "dir-lko",
    primaryCentreId: "ctr-lko",
  },
  coordLko: {
    id: "coord-lko",
    name: "Academic Coordinator — IOI Lucknow",
    employeeCode: "PW-004",
    systemRole: SystemRole.ACADEMIC_COORDINATOR,
    managerId: "dir-lko",
    primaryCentreId: "ctr-lko",
  },
  sst1Lko: {
    id: "sst1-lko",
    name: "SST Member 1 — IOI Lucknow",
    employeeCode: "PW-007",
    systemRole: SystemRole.SST_MEMBER,
    managerId: "dir-lko",
    primaryCentreId: "ctr-lko",
  },
  sst2Lko: {
    id: "sst2-lko",
    name: "SST Member 2 — IOI Lucknow",
    employeeCode: "PW-008",
    systemRole: SystemRole.SST_MEMBER,
    managerId: "dir-lko",
    primaryCentreId: "ctr-lko",
  },
  pyLko: {
    id: "py-lko",
    name: "Python Faculty — IOI Lucknow",
    employeeCode: "PW-009",
    systemRole: SystemRole.FACULTY,
    managerId: "hod-lko",
    primaryCentreId: "ctr-lko",
  },
  dsaLko: {
    id: "dsa-lko",
    name: "DSA Faculty — IOI Lucknow",
    employeeCode: "PW-011",
    systemRole: SystemRole.FACULTY,
    managerId: "hod-lko",
    primaryCentreId: "ctr-lko",
  },
};

const MANAGER_MAP = new Map<string, string | null>(
  Object.values(NODES).map((n) => [n.id, n.managerId])
);

describe("Peer & Lower-Hierarchy Assignment + Manager Approval Gate", () => {
  it("allows lower-hierarchy and same-level peer assignments while blocking upward assignments", () => {
    // HOD assigning to direct report Python Faculty
    expect(
      canAssignTarget({
        actor: NODES.hodLko,
        target: NODES.pyLko,
        managerByUserId: MANAGER_MAP,
      })
    ).toEqual({ allowed: true, relationship: "DIRECT_REPORT" });

    // Coordinator assigning to lower-tier Python Faculty (whose manager is HOD)
    expect(
      canAssignTarget({
        actor: NODES.coordLko,
        target: NODES.pyLko,
        managerByUserId: MANAGER_MAP,
      })
    ).toEqual({ allowed: true, relationship: "LOWER_TIER" });

    // Same-level peer assignment: Python Faculty -> DSA Faculty under same HOD
    expect(
      canAssignTarget({
        actor: NODES.pyLko,
        target: NODES.dsaLko,
        managerByUserId: MANAGER_MAP,
      })
    ).toEqual({ allowed: true, relationship: "PEER" });

    // Same-level peer assignment: SST Member 1 -> SST Member 2 under Director
    expect(
      canAssignTarget({
        actor: NODES.sst1Lko,
        target: NODES.sst2Lko,
        managerByUserId: MANAGER_MAP,
      })
    ).toEqual({ allowed: true, relationship: "PEER" });

    // Same-level cross-centre Director peer assignment
    expect(
      canAssignTarget({
        actor: NODES.dirLko,
        target: NODES.dirBlr,
        managerByUserId: MANAGER_MAP,
      })
    ).toEqual({ allowed: true, relationship: "PEER" });

    // Forbidden upward assignments
    expect(
      canAssignTarget({
        actor: NODES.pyLko,
        target: NODES.hodLko,
        managerByUserId: MANAGER_MAP,
      }).allowed
    ).toBe(false);

    expect(
      canAssignTarget({
        actor: NODES.hodLko,
        target: NODES.dirLko,
        managerByUserId: MANAGER_MAP,
      }).allowed
    ).toBe(false);
  });

  it("approves direct-manager and Academic Head assignments immediately, but gates non-manager assignments and notifies assignee's manager", () => {
    // Direct manager HOD -> Python Faculty: no external gate
    const directRes = evaluateExternalAssignmentApproval({
      creatorId: NODES.hodLko.id,
      creatorName: NODES.hodLko.name,
      creatorRole: SystemRole.HOD,
      taskTitle: "Grade Midterm Scripts",
      assignees: [
        {
          id: NODES.pyLko.id,
          name: NODES.pyLko.name,
          managerId: NODES.pyLko.managerId,
        },
      ],
      fallbackAcademicHeadId: NODES.head.id,
    });
    expect(directRes.requiresManagerApproval).toBe(false);
    expect(directRes.notifications).toHaveLength(0);

    // Academic Head -> any assignee: no external gate
    const headRes = evaluateExternalAssignmentApproval({
      creatorId: NODES.head.id,
      creatorName: NODES.head.name,
      creatorRole: SystemRole.ACADEMIC_HEAD,
      taskTitle: "Curriculum Audit",
      assignees: [
        {
          id: NODES.pyLko.id,
          name: NODES.pyLko.name,
          managerId: NODES.pyLko.managerId,
        },
      ],
      fallbackAcademicHeadId: NODES.head.id,
    });
    expect(headRes.requiresManagerApproval).toBe(false);

    // Peer assignment: Python Faculty -> DSA Faculty (not DSA Faculty's manager)
    const peerRes = evaluateExternalAssignmentApproval({
      creatorId: NODES.pyLko.id,
      creatorName: NODES.pyLko.name,
      creatorRole: SystemRole.FACULTY,
      taskTitle: "Co-host Algo Workshop",
      assignees: [
        {
          id: NODES.dsaLko.id,
          name: NODES.dsaLko.name,
          managerId: NODES.dsaLko.managerId,
        },
      ],
      fallbackAcademicHeadId: NODES.head.id,
    });
    expect(peerRes.requiresManagerApproval).toBe(true);
    expect(peerRes.pendingApproverId).toBe(NODES.hodLko.id);
    expect(peerRes.notifications).toHaveLength(1);
    expect(peerRes.notifications[0].targetUserId).toBe(NODES.hodLko.id);
    expect(peerRes.notifications[0].message).toContain(NODES.pyLko.name);
    expect(peerRes.notifications[0].message).toContain(NODES.dsaLko.name);
  });

  it("excludes PENDING_APPROVAL external tasks from planned utilization until manager approves", () => {
    const start = new Date(Date.UTC(2026, 11, 7)); // Mon
    const end = new Date(Date.UTC(2026, 11, 11)); // Fri
    const user: CapacityUserInput = {
      id: NODES.dsaLko.id,
      employeeCode: NODES.dsaLko.employeeCode,
      name: NODES.dsaLko.name,
      role: SystemRole.FACULTY,
      designation: "DSA Faculty — IOI Lucknow",
      dailyCapacityHours: 8,
      workingDays: [1, 2, 3, 4, 5],
      primaryCentreId: "ctr-lko",
      primaryCentreName: "IOI Lucknow",
    };

    const pendingCap = calculateUserCapacity({
      user,
      rangeStart: start,
      rangeEnd: end,
      holidays: [],
      leaves: [],
      tasks: [
        {
          assigneeId: user.id,
          assigneeIds: [user.id],
          estimatedHours: 16,
          startDate: start,
          dueDate: end,
          status: TaskStatus.TODO,
          approvalStatus: TaskApprovalStatus.PENDING_APPROVAL,
        },
      ],
      timesheets: [],
    });

    expect(pendingCap.plannedHours).toBe(0);
    expect(pendingCap.plannedUtilizationPct).toBe(0);

    const approvedCap = calculateUserCapacity({
      user,
      rangeStart: start,
      rangeEnd: end,
      holidays: [],
      leaves: [],
      tasks: [
        {
          assigneeId: user.id,
          assigneeIds: [user.id],
          estimatedHours: 16,
          startDate: start,
          dueDate: end,
          status: TaskStatus.TODO,
          approvalStatus: TaskApprovalStatus.APPROVED,
        },
      ],
      timesheets: [],
    });

    expect(approvedCap.plannedHours).toBe(16);
    expect(approvedCap.plannedUtilizationPct).toBe(40);
  });
});
