import type { SystemRole } from "@prisma/client";

export type Permission =
  | "org:read"
  | "org:manage"
  | "roles:manage"
  | "users:read"
  | "users:manage"
  | "holidays:manage"
  | "tasks:read"
  | "tasks:create"
  | "tasks:assign"
  | "tasks:smart_assign"
  | "timesheets:submit"
  | "timesheets:review"
  | "leaves:request"
  | "leaves:approve"
  | "alerts:read"
  | "alerts:resolve"
  | "reports:view"
  | "approvals:view";

export const ROLE_PERMISSIONS: Record<SystemRole, readonly Permission[]> = {
  ACADEMIC_HEAD: [
    "org:read",
    "org:manage",
    "roles:manage",
    "users:read",
    "users:manage",
    "holidays:manage",
    "tasks:read",
    "tasks:create",
    "tasks:assign",
    "tasks:smart_assign",
    "timesheets:submit",
    "timesheets:review",
    "leaves:request",
    "leaves:approve",
    "alerts:read",
    "alerts:resolve",
    "reports:view",
    "approvals:view",
  ],
  DIRECTOR: [
    "org:read",
    "users:read",
    "tasks:read",
    "tasks:create",
    "tasks:assign",
    "tasks:smart_assign",
    "timesheets:submit",
    "timesheets:review",
    "leaves:request",
    "leaves:approve",
    "alerts:read",
    "alerts:resolve",
    "reports:view",
    "approvals:view",
  ],
  HOD: [
    "org:read",
    "users:read",
    "tasks:read",
    "tasks:create",
    "tasks:assign",
    "tasks:smart_assign",
    "timesheets:submit",
    "timesheets:review",
    "leaves:request",
    "alerts:read",
    "approvals:view",
  ],
  ACADEMIC_COORDINATOR: [
    "org:read",
    "users:read",
    "tasks:read",
    "tasks:create",
    "tasks:assign",
    "tasks:smart_assign",
    "timesheets:submit",
    "leaves:request",
    "alerts:read",
  ],
  FACULTY: ["tasks:read", "timesheets:submit", "leaves:request"],
  FACILITY_MANAGER: ["tasks:read", "timesheets:submit", "leaves:request"],
  SST_MEMBER: ["tasks:read", "timesheets:submit", "leaves:request"],
};

export const SYSTEM_ROLE_LABELS: Record<SystemRole, string> = {
  ACADEMIC_HEAD: "Academic Head",
  DIRECTOR: "Director",
  HOD: "HOD",
  ACADEMIC_COORDINATOR: "Academic Coordinator",
  FACULTY: "Faculty",
  FACILITY_MANAGER: "Facility Manager",
  SST_MEMBER: "SST Member",
};

export const SYSTEM_ROLE_BADGE_STYLES: Record<SystemRole, string> = {
  ACADEMIC_HEAD: "bg-[#0F766E] text-white border-[#0F766E] hover:bg-[#115E59]",
  DIRECTOR: "bg-sky-50 text-sky-800 border-sky-200",
  HOD: "bg-emerald-50 text-emerald-800 border-emerald-200",
  ACADEMIC_COORDINATOR: "bg-amber-50 text-amber-800 border-amber-200",
  FACULTY: "bg-slate-100 text-slate-700 border-slate-200",
  FACILITY_MANAGER: "bg-stone-100 text-stone-700 border-stone-200",
  SST_MEMBER: "bg-teal-50 text-teal-800 border-teal-200",
};

export function isAcademicHead(role: SystemRole): boolean {
  return role === "ACADEMIC_HEAD";
}

export function isDirectorOrAbove(role: SystemRole): boolean {
  return role === "ACADEMIC_HEAD" || role === "DIRECTOR";
}

export function isManagerialRole(role: SystemRole): boolean {
  return role === "ACADEMIC_HEAD" || role === "DIRECTOR" || role === "HOD";
}

export function canAssignTasksRole(role: SystemRole): boolean {
  return (
    role === "ACADEMIC_HEAD" ||
    role === "DIRECTOR" ||
    role === "HOD" ||
    role === "ACADEMIC_COORDINATOR"
  );
}

export function isContributorOnlyRole(role: SystemRole): boolean {
  return (
    role === "FACULTY" ||
    role === "FACILITY_MANAGER" ||
    role === "SST_MEMBER"
  );
}

export function hasPermission(
  role: SystemRole,
  permission: Permission
): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function getPermissionsForRole(role: SystemRole): Permission[] {
  return [...ROLE_PERMISSIONS[role]];
}

export interface UniqueLoginRolePreset {
  key: string;
  email: string;
  role: SystemRole;
  label: string;
  subtitle: string;
}

export const LOGIN_UNIQUE_ROLES: UniqueLoginRolePreset[] = [
  {
    key: "ACADEMIC_HEAD",
    email: "academic.head@pwioi.edu",
    role: "ACADEMIC_HEAD",
    label: "Academic Head",
    subtitle: "Global Root · All 4 Centres",
  },
  {
    key: "DIRECTOR",
    email: "director.lko@pwioi.edu",
    role: "DIRECTOR",
    label: "Director (Centre Director)",
    subtitle: "Default: IOI Lucknow",
  },
  {
    key: "HOD",
    email: "hod.lko@pwioi.edu",
    role: "HOD",
    label: "HOD (Head of Department)",
    subtitle: "B.Tech Academics · IOI Lucknow",
  },
  {
    key: "ACADEMIC_COORDINATOR",
    email: "coordinator.lko@pwioi.edu",
    role: "ACADEMIC_COORDINATOR",
    label: "Academic Coordinator",
    subtitle: "Academic Ops · IOI Lucknow",
  },
  {
    key: "FACULTY",
    email: "faculty.python.lko@pwioi.edu",
    role: "FACULTY",
    label: "Faculty (B.Tech Domain)",
    subtitle: "Python / Java / DSA / CF / FSD",
  },
  {
    key: "PW_SKILLS",
    email: "pwskills.fsd.lko@pwioi.edu",
    role: "FACULTY",
    label: "PW Skills Team Member",
    subtitle: "FSD & Data Analytics Tracks",
  },
  {
    key: "FACILITY_MANAGER",
    email: "facility.lko@pwioi.edu",
    role: "FACILITY_MANAGER",
    label: "Facility Manager",
    subtitle: "Campus Infrastructure & Ops",
  },
  {
    key: "SST_MEMBER",
    email: "sst.member1.lko@pwioi.edu",
    role: "SST_MEMBER",
    label: "SST Team Member",
    subtitle: "Student Success Team",
  },
];
