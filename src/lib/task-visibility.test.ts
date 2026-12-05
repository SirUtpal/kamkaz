import { describe, expect, it } from "vitest";
import { SystemRole } from "@prisma/client";
import {
  buildTaskVisibilityWhere,
  canViewTask,
  collectSubordinateIds,
} from "./task-visibility";

// Replicated hierarchy graph:
// Academic Head (head)
// ├── Director Lucknow (dir-lko)
// │   ├── HOD Lucknow (hod-lko)
// │   │   ├── Python Faculty Lucknow (py-lko)
// │   │   └── DSA Faculty Lucknow (dsa-lko)
// │   └── Academic Coordinator Lucknow (coord-lko)
// └── Director Bangalore (dir-blr)
//     └── HOD Bangalore (hod-blr)
const MANAGER_MAP = new Map<string, string | null>([
  ["head", null],
  ["dir-lko", "head"],
  ["hod-lko", "dir-lko"],
  ["py-lko", "hod-lko"],
  ["dsa-lko", "hod-lko"],
  ["coord-lko", "dir-lko"],
  ["dir-blr", "head"],
  ["hod-blr", "dir-blr"],
]);

describe("Hierarchical Task Visibility & Peer Isolation", () => {
  it("shows HOD -> Faculty task to Faculty, HOD, Director, and Academic Head, but hides it from lateral peers", () => {
    const task = {
      creatorId: "hod-lko",
      assigneeId: "py-lko",
      assigneeIds: ["py-lko"],
    };

    // Creator (HOD) & Assignee (Python Faculty) can see it
    expect(
      canViewTask({
        viewerId: "hod-lko",
        viewerRole: SystemRole.HOD,
        task,
        managerByUserId: MANAGER_MAP,
      })
    ).toBe(true);
    expect(
      canViewTask({
        viewerId: "py-lko",
        viewerRole: SystemRole.FACULTY,
        task,
        managerByUserId: MANAGER_MAP,
      })
    ).toBe(true);

    // Upward reporting ancestors (Director & Academic Head) can see it
    expect(
      canViewTask({
        viewerId: "dir-lko",
        viewerRole: SystemRole.DIRECTOR,
        task,
        managerByUserId: MANAGER_MAP,
      })
    ).toBe(true);
    expect(
      canViewTask({
        viewerId: "head",
        viewerRole: SystemRole.ACADEMIC_HEAD,
        task,
        managerByUserId: MANAGER_MAP,
      })
    ).toBe(true);

    // Lateral peers (DSA Faculty under same HOD, Academic Coordinator, other centre HOD/Director) CANNOT see it
    expect(
      canViewTask({
        viewerId: "dsa-lko",
        viewerRole: SystemRole.FACULTY,
        task,
        managerByUserId: MANAGER_MAP,
      })
    ).toBe(false);
    expect(
      canViewTask({
        viewerId: "coord-lko",
        viewerRole: SystemRole.ACADEMIC_COORDINATOR,
        task,
        managerByUserId: MANAGER_MAP,
      })
    ).toBe(false);
    expect(
      canViewTask({
        viewerId: "hod-blr",
        viewerRole: SystemRole.HOD,
        task,
        managerByUserId: MANAGER_MAP,
      })
    ).toBe(false);
    expect(
      canViewTask({
        viewerId: "dir-blr",
        viewerRole: SystemRole.DIRECTOR,
        task,
        managerByUserId: MANAGER_MAP,
      })
    ).toBe(false);
  });

  it("hides Director -> HOD task from peer Coordinators, peer HODs, and lower Faculties, while Academic Head sees it", () => {
    const task = {
      creatorId: "dir-lko",
      assigneeId: "hod-lko",
      assigneeIds: ["hod-lko"],
    };

    expect(
      canViewTask({
        viewerId: "dir-lko",
        viewerRole: SystemRole.DIRECTOR,
        task,
        managerByUserId: MANAGER_MAP,
      })
    ).toBe(true);
    expect(
      canViewTask({
        viewerId: "hod-lko",
        viewerRole: SystemRole.HOD,
        task,
        managerByUserId: MANAGER_MAP,
      })
    ).toBe(true);
    expect(
      canViewTask({
        viewerId: "head",
        viewerRole: SystemRole.ACADEMIC_HEAD,
        task,
        managerByUserId: MANAGER_MAP,
      })
    ).toBe(true);

    // Peer Coordinator, other centre HOD, and lower Faculty under HOD CANNOT see it
    expect(
      canViewTask({
        viewerId: "coord-lko",
        viewerRole: SystemRole.ACADEMIC_COORDINATOR,
        task,
        managerByUserId: MANAGER_MAP,
      })
    ).toBe(false);
    expect(
      canViewTask({
        viewerId: "hod-blr",
        viewerRole: SystemRole.HOD,
        task,
        managerByUserId: MANAGER_MAP,
      })
    ).toBe(false);
    expect(
      canViewTask({
        viewerId: "py-lko",
        viewerRole: SystemRole.FACULTY,
        task,
        managerByUserId: MANAGER_MAP,
      })
    ).toBe(false);
  });

  it("builds Prisma visibility filters restricted to viewer + downward reporting subtree", () => {
    const hodSubordinates = collectSubordinateIds("hod-lko", MANAGER_MAP);
    expect(hodSubordinates.sort()).toEqual(["dsa-lko", "py-lko"]);

    const coordSubordinates = collectSubordinateIds("coord-lko", MANAGER_MAP);
    expect(coordSubordinates).toEqual([]);

    const coordWhere = buildTaskVisibilityWhere({
      viewerId: "coord-lko",
      viewerRole: SystemRole.ACADEMIC_COORDINATOR,
      subordinateIds: coordSubordinates,
    });
    expect(coordWhere).toEqual({
      OR: [
        { creatorId: { in: ["coord-lko"] } },
        { assigneeId: { in: ["coord-lko"] } },
        { assignees: { some: { userId: { in: ["coord-lko"] } } } },
        { pendingApproverId: "coord-lko" },
      ],
    });

    expect(
      buildTaskVisibilityWhere({
        viewerId: "head",
        viewerRole: SystemRole.ACADEMIC_HEAD,
        subordinateIds: [],
      })
    ).toEqual({});
  });
});
