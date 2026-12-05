import { describe, expect, it } from "vitest";
import { buildAuthErrorResponse, isDemoModeAllowed } from "@/lib/auth-helpers";
import { LOGIN_UNIQUE_ROLES } from "@/lib/permissions";

describe("isDemoModeAllowed", () => {
  it("allows demo switching in production when NEXT_PUBLIC_DEMO_MODE is true", () => {
    expect(isDemoModeAllowed("true", "production")).toBe(true);
    expect(isDemoModeAllowed(" TRUE ", "production")).toBe(true);
  });

  it("blocks demo switching in production unless NEXT_PUBLIC_DEMO_MODE is true", () => {
    expect(isDemoModeAllowed(undefined, "production")).toBe(false);
    expect(isDemoModeAllowed("false", "production")).toBe(false);
    expect(isDemoModeAllowed("false", "development")).toBe(false);
  });

  it("allows demo switching outside production unless explicitly false", () => {
    expect(isDemoModeAllowed(undefined, "development")).toBe(true);
    expect(isDemoModeAllowed("true", "test")).toBe(true);
  });
});

describe("buildAuthErrorResponse", () => {
  it("reports missing JWT_SECRET cleanly", () => {
    const res = buildAuthErrorResponse(
      new Error("JWT_SECRET environment variable must be configured in production."),
      "Failed to switch demo role"
    );
    expect(res.status).toBe(500);
    expect(res.body.code).toBe("JWT_SECRET_MISSING");
  });

  it("reports missing database schema tables as 503 SCHEMA_NOT_READY", () => {
    const err = Object.assign(
      new Error('The table "public.User" does not exist in the current database.'),
      { code: "P2021" }
    );
    const res = buildAuthErrorResponse(err, "Failed to switch demo role");
    expect(res.status).toBe(503);
    expect(res.body.code).toBe("SCHEMA_NOT_READY");
  });

  it("reports unreachable database and redacts URLs", () => {
    const err = Object.assign(
      new Error(
        "Can't reach database server at postgresql://user:secret@host:5432/db"
      ),
      { name: "PrismaClientInitializationError", code: "P1001" }
    );
    const res = buildAuthErrorResponse(err, "Failed to switch demo role");
    expect(res.status).toBe(503);
    expect(res.body.code).toBe("DATABASE_UNAVAILABLE");

    const fallback = buildAuthErrorResponse(
      new Error("Unexpected error connecting to postgresql://u:p@host/db"),
      "Authentication service failed"
    );
    expect(fallback.body.error).not.toContain("u:p@host");
    expect(fallback.body.error).toContain("[redacted-database-url]");
  });
});

describe("LOGIN_UNIQUE_ROLES presets", () => {
  it("includes all 8 PW-IOI one-click roles matching seeded accounts", () => {
    expect(LOGIN_UNIQUE_ROLES).toHaveLength(8);
    expect(LOGIN_UNIQUE_ROLES.map((r) => r.email)).toEqual([
      "academic.head@pwioi.edu",
      "director.lko@pwioi.edu",
      "hod.lko@pwioi.edu",
      "coordinator.lko@pwioi.edu",
      "faculty.python.lko@pwioi.edu",
      "pwskills.fsd.lko@pwioi.edu",
      "facility.lko@pwioi.edu",
      "sst.member1.lko@pwioi.edu",
    ]);
  });
});
