import { describe, expect, it } from "vitest";
import { buildOrgTree, type FlatOrgUnit } from "./org-tree";

describe("buildOrgTree", () => {
  it("builds recursive hierarchy and deduplicates matrix members in parent headcount", () => {
    const units: FlatOrgUnit[] = [
      {
        id: "org-1",
        code: "ORG-PWIOI",
        name: "PW-IOI",
        type: "ORGANIZATION",
        description: null,
        parentId: null,
        leadName: "Ananya",
        memberUserIds: [],
      },
      {
        id: "ctr-1",
        code: "CTR-BLR",
        name: "Bengaluru",
        type: "CENTRE",
        description: null,
        parentId: "org-1",
        leadName: "Vikram",
        memberUserIds: [],
      },
      {
        id: "dept-1",
        code: "DEPT-ENG",
        name: "Engineering",
        type: "DEPARTMENT",
        description: null,
        parentId: "ctr-1",
        leadName: "Vikram",
        memberUserIds: [],
      },
      {
        id: "team-1",
        code: "TEAM-PLAT",
        name: "Platform",
        type: "TEAM",
        description: null,
        parentId: "dept-1",
        leadName: "Arjun",
        memberUserIds: ["u1", "u2"],
      },
      {
        id: "sub-1",
        code: "SUB-INFRA",
        name: "Cloud & DevOps",
        type: "SUB_TEAM",
        description: null,
        parentId: "team-1",
        leadName: "Divya",
        memberUserIds: ["u2", "u3"],
      },
    ];

    const tree = buildOrgTree(units);
    expect(tree).toHaveLength(1);
    const org = tree[0];
    expect(org.name).toBe("PW-IOI");
    expect(org.totalHeadcount).toBe(3);
    expect(org.directHeadcount).toBe(0);

    const team = org.children[0].children[0].children[0];
    expect(team.code).toBe("TEAM-PLAT");
    expect(team.directHeadcount).toBe(2);
    expect(team.totalHeadcount).toBe(3);
    expect(team.children[0].code).toBe("SUB-INFRA");
    expect(team.children[0].directHeadcount).toBe(2);
  });

  it("treats scoped subtree units whose parent is omitted as root nodes", () => {
    const scopedUnits: FlatOrgUnit[] = [
      {
        id: "team-1",
        code: "TEAM-PLAT",
        name: "Platform",
        type: "TEAM",
        description: null,
        parentId: "dept-1", // omitted from scoped slice
        leadName: "Arjun",
        memberUserIds: ["u1", "u2"],
      },
      {
        id: "sub-1",
        code: "SUB-INFRA",
        name: "Cloud & DevOps",
        type: "SUB_TEAM",
        description: null,
        parentId: "team-1",
        leadName: "Divya",
        memberUserIds: ["u2", "u3"],
      },
    ];

    const tree = buildOrgTree(scopedUnits);
    expect(tree).toHaveLength(1);
    expect(tree[0].code).toBe("TEAM-PLAT");
    expect(tree[0].children).toHaveLength(1);
    expect(tree[0].children[0].code).toBe("SUB-INFRA");
    expect(tree[0].totalHeadcount).toBe(3);
  });
});
