import { describe, expect, it } from "vitest";
import { getPermissionsForRole, hasPermission } from "./permissions";

describe("RBAC Permission Matrix (PW-IOI 7-Tier SystemRole)", () => {
  it("grants full organization, role builder, user, holiday, and reporting permissions to ACADEMIC_HEAD", () => {
    expect(hasPermission("ACADEMIC_HEAD", "org:manage")).toBe(true);
    expect(hasPermission("ACADEMIC_HEAD", "roles:manage")).toBe(true);
    expect(hasPermission("ACADEMIC_HEAD", "users:manage")).toBe(true);
    expect(hasPermission("ACADEMIC_HEAD", "holidays:manage")).toBe(true);
    expect(hasPermission("ACADEMIC_HEAD", "reports:view")).toBe(true);
    expect(hasPermission("ACADEMIC_HEAD", "approvals:view")).toBe(true);
    expect(hasPermission("ACADEMIC_HEAD", "tasks:smart_assign")).toBe(true);
  });

  it("grants centre oversight, approval, and reporting permissions to DIRECTOR without role/org admin", () => {
    expect(hasPermission("DIRECTOR", "org:read")).toBe(true);
    expect(hasPermission("DIRECTOR", "approvals:view")).toBe(true);
    expect(hasPermission("DIRECTOR", "leaves:approve")).toBe(true);
    expect(hasPermission("DIRECTOR", "timesheets:review")).toBe(true);
    expect(hasPermission("DIRECTOR", "reports:view")).toBe(true);
    expect(hasPermission("DIRECTOR", "tasks:smart_assign")).toBe(true);
    expect(hasPermission("DIRECTOR", "org:manage")).toBe(false);
    expect(hasPermission("DIRECTOR", "roles:manage")).toBe(false);
    expect(hasPermission("DIRECTOR", "users:manage")).toBe(false);
    expect(hasPermission("DIRECTOR", "holidays:manage")).toBe(false);
  });

  it("grants department assignment and timesheet review to HOD without global reports or leave approval", () => {
    expect(hasPermission("HOD", "org:read")).toBe(true);
    expect(hasPermission("HOD", "tasks:create")).toBe(true);
    expect(hasPermission("HOD", "tasks:smart_assign")).toBe(true);
    expect(hasPermission("HOD", "timesheets:review")).toBe(true);
    expect(hasPermission("HOD", "approvals:view")).toBe(true);
    expect(hasPermission("HOD", "alerts:read")).toBe(true);
    expect(hasPermission("HOD", "reports:view")).toBe(false);
    expect(hasPermission("HOD", "leaves:approve")).toBe(false);
    expect(hasPermission("HOD", "org:manage")).toBe(false);
  });

  it("grants coordination & task assignment to ACADEMIC_COORDINATOR without managerial approvals", () => {
    expect(hasPermission("ACADEMIC_COORDINATOR", "org:read")).toBe(true);
    expect(hasPermission("ACADEMIC_COORDINATOR", "tasks:create")).toBe(true);
    expect(hasPermission("ACADEMIC_COORDINATOR", "tasks:assign")).toBe(true);
    expect(hasPermission("ACADEMIC_COORDINATOR", "tasks:smart_assign")).toBe(true);
    expect(hasPermission("ACADEMIC_COORDINATOR", "approvals:view")).toBe(false);
    expect(hasPermission("ACADEMIC_COORDINATOR", "timesheets:review")).toBe(false);
    expect(hasPermission("ACADEMIC_COORDINATOR", "reports:view")).toBe(false);
  });

  it("restricts FACULTY, FACILITY_MANAGER, and SST_MEMBER to contributor self-service permissions", () => {
    for (const role of [
      "FACULTY",
      "FACILITY_MANAGER",
      "SST_MEMBER",
    ] as const) {
      expect(hasPermission(role, "tasks:read")).toBe(true);
      expect(hasPermission(role, "timesheets:submit")).toBe(true);
      expect(hasPermission(role, "leaves:request")).toBe(true);

      expect(hasPermission(role, "org:read")).toBe(false);
      expect(hasPermission(role, "org:manage")).toBe(false);
      expect(hasPermission(role, "roles:manage")).toBe(false);
      expect(hasPermission(role, "users:manage")).toBe(false);
      expect(hasPermission(role, "approvals:view")).toBe(false);
      expect(hasPermission(role, "leaves:approve")).toBe(false);
      expect(hasPermission(role, "timesheets:review")).toBe(false);
      expect(hasPermission(role, "tasks:smart_assign")).toBe(false);
      expect(hasPermission(role, "reports:view")).toBe(false);

      expect(getPermissionsForRole(role)).toHaveLength(3);
    }
  });
});
