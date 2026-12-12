import { describe, expect, it } from "vitest";
import { SystemRole } from "@prisma/client";
import { canManageMemberEmail, canManageUserSkills } from "./skills-auth";

const ACADEMIC_HEAD = {
  id: "u-head",
  systemRole: SystemRole.ACADEMIC_HEAD,
  managerId: null,
};

const DIRECTOR_LKO = {
  id: "u-dir-lko",
  systemRole: SystemRole.DIRECTOR,
  managerId: "u-head",
};

const DIRECTOR_NOI = {
  id: "u-dir-noi",
  systemRole: SystemRole.DIRECTOR,
  managerId: "u-head",
};

const HOD_LKO = {
  id: "u-hod-lko",
  systemRole: SystemRole.HOD,
  managerId: "u-dir-lko",
};

const COORD_LKO = {
  id: "u-coord-lko",
  systemRole: SystemRole.ACADEMIC_COORDINATOR,
  managerId: "u-dir-lko",
};

const FACULTY_PY_LKO = {
  id: "u-fac-py-lko",
  systemRole: SystemRole.FACULTY,
  managerId: "u-hod-lko",
};

const FACULTY_DSA_LKO = {
  id: "u-fac-dsa-lko",
  systemRole: SystemRole.FACULTY,
  managerId: "u-hod-lko",
};

const FACULTY_NOI = {
  id: "u-fac-noi",
  systemRole: SystemRole.FACULTY,
  managerId: "u-hod-noi",
};

describe("Phase 12 — User Skill Management Permissions", () => {
  it("allows self-skill editing ONLY for ACADEMIC_HEAD", () => {
    expect(canManageUserSkills(ACADEMIC_HEAD, ACADEMIC_HEAD)).toBe(true);
    expect(canManageUserSkills(DIRECTOR_LKO, DIRECTOR_LKO, [DIRECTOR_LKO.id])).toBe(false);
    expect(canManageUserSkills(HOD_LKO, HOD_LKO, [HOD_LKO.id])).toBe(false);
    expect(canManageUserSkills(COORD_LKO, COORD_LKO, [COORD_LKO.id])).toBe(false);
    expect(canManageUserSkills(FACULTY_PY_LKO, FACULTY_PY_LKO, [FACULTY_PY_LKO.id])).toBe(false);
  });

  it("allows managers to manage skills for subordinates in their scope", () => {
    const hodScope = [HOD_LKO.id, FACULTY_PY_LKO.id, FACULTY_DSA_LKO.id];
    expect(canManageUserSkills(HOD_LKO, FACULTY_PY_LKO, hodScope)).toBe(true);
    expect(canManageUserSkills(HOD_LKO, FACULTY_DSA_LKO, hodScope)).toBe(true);

    const directorScope = [
      DIRECTOR_LKO.id,
      HOD_LKO.id,
      COORD_LKO.id,
      FACULTY_PY_LKO.id,
    ];
    expect(canManageUserSkills(DIRECTOR_LKO, HOD_LKO, directorScope)).toBe(true);
    expect(canManageUserSkills(DIRECTOR_LKO, COORD_LKO, directorScope)).toBe(true);
    expect(canManageUserSkills(DIRECTOR_LKO, FACULTY_PY_LKO, directorScope)).toBe(true);
    expect(canManageUserSkills(ACADEMIC_HEAD, FACULTY_NOI)).toBe(true);
  });

  it("blocks lateral peers, upward targets, contributors, and out-of-scope users", () => {
    // HOD cannot edit peer Coordinator or another centre's Director/Faculty
    expect(
      canManageUserSkills(HOD_LKO, COORD_LKO, [HOD_LKO.id, COORD_LKO.id])
    ).toBe(false);
    expect(
      canManageUserSkills(HOD_LKO, DIRECTOR_LKO, [HOD_LKO.id, FACULTY_PY_LKO.id])
    ).toBe(false);
    expect(
      canManageUserSkills(HOD_LKO, FACULTY_NOI, [HOD_LKO.id, FACULTY_PY_LKO.id])
    ).toBe(false);

    // Academic Coordinator cannot edit peer HOD even if HOD shares B.Tech OrgUnit scope
    expect(
      canManageUserSkills(COORD_LKO, HOD_LKO, [COORD_LKO.id, HOD_LKO.id])
    ).toBe(false);

    // Director cannot edit peer Director or other centre faculty
    expect(
      canManageUserSkills(DIRECTOR_LKO, DIRECTOR_NOI, [DIRECTOR_LKO.id, HOD_LKO.id])
    ).toBe(false);
    expect(
      canManageUserSkills(DIRECTOR_LKO, FACULTY_NOI, [DIRECTOR_LKO.id, HOD_LKO.id])
    ).toBe(false);

    // Contributor roles cannot edit peer or any other user's skills
    expect(
      canManageUserSkills(FACULTY_PY_LKO, FACULTY_DSA_LKO, [FACULTY_PY_LKO.id])
    ).toBe(false);
  });

  it("allows Academic Head and Managers to edit/clear scoped emails while blocking peers and upward edits", () => {
    const hodScope = [HOD_LKO.id, FACULTY_PY_LKO.id, FACULTY_DSA_LKO.id];
    expect(canManageMemberEmail(ACADEMIC_HEAD, FACULTY_NOI)).toBe(true);
    expect(canManageMemberEmail(HOD_LKO, FACULTY_PY_LKO, hodScope)).toBe(true);
    expect(canManageMemberEmail(HOD_LKO, HOD_LKO, hodScope)).toBe(true);
    expect(canManageMemberEmail(HOD_LKO, DIRECTOR_LKO, hodScope)).toBe(false);
    expect(
      canManageMemberEmail(HOD_LKO, COORD_LKO, [HOD_LKO.id, COORD_LKO.id])
    ).toBe(false);
    expect(
      canManageMemberEmail(FACULTY_PY_LKO, FACULTY_PY_LKO, [FACULTY_PY_LKO.id])
    ).toBe(false);
  });
});
