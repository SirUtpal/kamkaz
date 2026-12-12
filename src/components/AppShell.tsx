"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { SystemRole } from "@prisma/client";
import {
  BarChart3,
  Bell,
  CalendarDays,
  Check,
  CheckSquare,
  ChevronDown,
  Clock,
  LayoutDashboard,
  ListTodo,
  LogOut,
  MapPin,
  Network,
  Search,
  Sparkles,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import {
  hasPermission,
  SYSTEM_ROLE_BADGE_STYLES,
  SYSTEM_ROLE_LABELS,
  type Permission,
} from "@/lib/permissions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";

interface SwitcherUserRecord {
  id: string;
  employeeCode: string;
  email: string | null;
  name: string;
  systemRole: SystemRole;
  roleDefinition: {
    id: string;
    code: string;
    name: string;
    departmentOrTrack: string | null;
  } | null;
  specialization: string | null;
  designation: string | null;
  primaryCentreId: string | null;
  primaryCentre: { id: string; code: string; name: string } | null;
}

const CENTRE_GROUP_ORDER = [
  "Global",
  "IOI Lucknow",
  "IOI Bangalore",
  "IOI Pune",
  "IOI Noida",
];

function getRoleOrderWeight(u: SwitcherUserRecord): number {
  if (u.systemRole === "ACADEMIC_HEAD") return 0;
  if (u.systemRole === "DIRECTOR") return 1;
  if (u.systemRole === "HOD") return 2;
  if (u.systemRole === "ACADEMIC_COORDINATOR") return 3;
  if (u.systemRole === "FACILITY_MANAGER") return 4;
  if (u.roleDefinition?.departmentOrTrack === "PW Skills") return 5;
  if (u.systemRole === "SST_MEMBER") return 6;
  return 7;
}

export interface AppShellUser {
  id: string;
  name: string;
  email: string | null;
  employeeCode: string;
  role: SystemRole;
  roleDefinitionName?: string | null;
  specialization?: string | null;
  designation: string | null;
  primaryCentreName: string | null;
}

interface NavItem {
  label: string;
  href?: string;
  icon: React.ComponentType<{ className?: string }>;
  permission?: Permission;
  phaseBadge?: string;
}

const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", href: "/", icon: LayoutDashboard },
  {
    label: "Org & Capacity",
    href: "/org",
    icon: Network,
    permission: "org:read",
  },
  {
    label: "Leaves & Holidays",
    href: "/leaves",
    icon: CalendarDays,
    permission: "leaves:request",
  },
  {
    label: "Tasks",
    href: "/tasks",
    icon: ListTodo,
    permission: "tasks:read",
  },
  {
    label: "Smart Task",
    href: "/smart-task",
    icon: Sparkles,
    permission: "tasks:read",
  },
  {
    label: "Timesheets",
    href: "/timesheets",
    icon: Clock,
    permission: "timesheets:submit",
  },
  {
    label: "Team Approvals",
    href: "/timesheets?tab=approvals",
    icon: CheckSquare,
    permission: "approvals:view",
  },
  {
    label: "Alerts",
    href: "/alerts",
    icon: Bell,
    permission: "alerts:read",
  },
  {
    label: "Reports",
    href: "/reports",
    icon: BarChart3,
    permission: "reports:view",
  },
];

const DEMO_MODE_ENV = process.env.NEXT_PUBLIC_DEMO_MODE?.trim().toLowerCase();
const DEMO_ENABLED =
  process.env.NODE_ENV !== "production"
    ? DEMO_MODE_ENV !== "false"
    : DEMO_MODE_ENV === "true";

export function AppShell({
  user,
  unreadAlertCount = 0,
  level2EscalationCount = 0,
  children,
}: {
  user: AppShellUser;
  unreadAlertCount?: number;
  level2EscalationCount?: number;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [switchingRole, setSwitchingRole] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [switcherSearch, setSwitcherSearch] = useState("");
  const [switcherGroupFilter, setSwitcherGroupFilter] = useState<string>("ALL");
  const [switchableUsers, setSwitchableUsers] = useState<SwitcherUserRecord[]>([]);
  const [loadingSwitcherUsers, setLoadingSwitcherUsers] = useState(false);
  const switcherRef = useRef<HTMLDivElement | null>(null);
  const [bellOverride, setBellOverride] = useState<{
    propCount: number;
    count: number;
    level2Count?: number;
  } | null>(null);

  const bellCount =
    bellOverride && bellOverride.propCount === unreadAlertCount
      ? bellOverride.count
      : unreadAlertCount;

  const activeLevel2Count =
    bellOverride &&
    bellOverride.propCount === unreadAlertCount &&
    typeof bellOverride.level2Count === "number"
      ? bellOverride.level2Count
      : level2EscalationCount;

  useEffect(() => {
    function handleAlertsUpdated(e: Event) {
      const custom = e as CustomEvent<{
        unreadCount?: number;
        level2EscalationCount?: number;
      }>;
      if (typeof custom.detail?.unreadCount === "number") {
        setBellOverride({
          propCount: unreadAlertCount,
          count: custom.detail.unreadCount,
          level2Count: custom.detail.level2EscalationCount,
        });
      }
    }
    window.addEventListener("kamkaz:alerts-updated", handleAlertsUpdated);
    return () => {
      window.removeEventListener(
        "kamkaz:alerts-updated",
        handleAlertsUpdated
      );
    };
  }, [unreadAlertCount]);

  const visibleNavItems = NAV_ITEMS.filter(
    (item) => !item.permission || hasPermission(user.role, item.permission)
  );

  const roleBadgeLabel =
    user.roleDefinitionName ?? SYSTEM_ROLE_LABELS[user.role];
  const roleBadgeClassName = SYSTEM_ROLE_BADGE_STYLES[user.role];

  async function refreshSwitchableUsers() {
    if (!DEMO_ENABLED) return;
    setLoadingSwitcherUsers(true);
    try {
      const res = await fetch("/api/auth/demo-switch", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setSwitchableUsers(data.users ?? []);
      }
    } finally {
      setLoadingSwitcherUsers(false);
    }
  }

  useEffect(() => {
    if (!DEMO_ENABLED) return;
    let cancelled = false;
    fetch("/api/auth/demo-switch", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.users) {
          setSwitchableUsers(data.users);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [user.id]);

  useEffect(() => {
    if (!switcherOpen) return;
    function handleOutsideClick(e: MouseEvent) {
      if (
        switcherRef.current &&
        !switcherRef.current.contains(e.target as Node)
      ) {
        setSwitcherOpen(false);
      }
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === "Escape") setSwitcherOpen(false);
    }
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [switcherOpen]);

  const groupedSwitcherUsers = useMemo(() => {
    const q = switcherSearch.trim().toLowerCase();
    const groupsMap = new Map<string, SwitcherUserRecord[]>();

    for (const u of switchableUsers) {
      const groupName =
        u.systemRole === "ACADEMIC_HEAD" || !u.primaryCentre
          ? "Global"
          : u.primaryCentre.name;

      if (switcherGroupFilter !== "ALL" && groupName !== switcherGroupFilter) {
        continue;
      }

      if (q) {
        const hay = [
          u.name,
          u.email ?? "",
          u.employeeCode,
          u.specialization ?? "",
          u.designation ?? "",
          u.roleDefinition?.name ?? "",
          SYSTEM_ROLE_LABELS[u.systemRole],
          groupName,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) continue;
      }

      const list = groupsMap.get(groupName) ?? [];
      list.push(u);
      groupsMap.set(groupName, list);
    }

    const sortedGroupNames = Array.from(groupsMap.keys()).sort((a, b) => {
      const idxA = CENTRE_GROUP_ORDER.indexOf(a);
      const idxB = CENTRE_GROUP_ORDER.indexOf(b);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.localeCompare(b);
    });

    return sortedGroupNames.map((group) => ({
      group,
      users: (groupsMap.get(group) ?? [])
        .slice()
        .sort((a, b) => {
          const wDiff = getRoleOrderWeight(a) - getRoleOrderWeight(b);
          return wDiff !== 0 ? wDiff : a.employeeCode.localeCompare(b.employeeCode);
        }),
    }));
  }, [switchableUsers, switcherSearch, switcherGroupFilter]);

  async function handleRoleSwitch(targetUserId: string) {
    if (targetUserId === user.id || switchingRole) return;
    setSwitchingRole(true);
    setSwitchError(null);
    try {
      const res = await fetch("/api/auth/demo-switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: targetUserId }),
      });
      if (res.ok) {
        setSwitcherOpen(false);
        setSwitcherSearch("");
        router.refresh();
      } else {
        const data = await res.json().catch(() => ({}));
        setSwitchError(data.error ?? "Failed to switch demo role");
      }
    } catch {
      setSwitchError("Network error while switching demo role");
    } finally {
      setSwitchingRole(false);
    }
  }

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <div className="min-h-screen flex bg-[#F7F9FC] text-slate-900">
      {/* Left Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 border-r border-slate-200/90 bg-white">
        <div className="flex h-16 items-center px-5 border-b border-slate-200/90">
          <BrandLogo
            size="md"
            showSubtitle
            subtitle="PW-IOI · Enterprise"
          />
        </div>

        <nav
          aria-label="Primary Sidebar Navigation"
          className="flex-1 px-3 py-4 space-y-1 overflow-y-auto"
        >
          <div className="px-2.5 pb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Workspace ({roleBadgeLabel})
          </div>
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const baseHref = item.href?.split("?")[0];
            const isActive =
              item.href === "/"
                ? pathname === "/"
                : item.href === "/tasks"
                  ? pathname.startsWith("/tasks")
                  : Boolean(
                      baseHref &&
                        !item.href?.includes("?") &&
                        pathname.startsWith(baseHref)
                    );
            if (item.href) {
              return (
                <Link
                  key={item.label}
                  href={item.href}
                  className={
                    isActive
                      ? "flex items-center justify-between rounded-lg border-l-2 border-[#0F766E] bg-[#F0FDFA] px-3 py-2 text-sm font-semibold text-[#0F766E] transition-colors duration-150"
                      : "flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 transition-colors duration-150"
                  }
                >
                  <span className="flex items-center gap-3">
                    <Icon
                      className={
                        isActive
                          ? "h-4 w-4 text-[#0F766E]"
                          : "h-4 w-4 text-slate-400"
                      }
                    />
                    {item.label}
                  </span>
                </Link>
              );
            }

            return (
              <div
                key={item.label}
                aria-disabled="true"
                title={`${item.label} unlocks in ${item.phaseBadge}`}
                className="flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium text-slate-400 cursor-not-allowed select-none"
              >
                <span className="flex items-center gap-3">
                  <Icon className="h-4 w-4 text-slate-300" />
                  {item.label}
                </span>
                {item.phaseBadge && (
                  <Badge
                    variant="secondary"
                    className="h-4 px-1.5 text-[10px] font-medium bg-slate-100 text-slate-500"
                  >
                    {item.phaseBadge}
                  </Badge>
                )}
              </div>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200/90 bg-slate-50/60">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-600">Platform</span>
            <Badge className="bg-[#0F766E] text-white hover:bg-[#0F766E]">
              v1.0
            </Badge>
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
            Capacity planning, smart allocation &amp; executive reporting.
          </p>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 md:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-slate-200/90 bg-white/95 backdrop-blur px-6">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo markOnly size="sm" className="md:hidden" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-sm font-semibold text-slate-900 truncate">
                  {user.name}
                </span>
                <Badge
                  variant="outline"
                  data-testid="topbar-role-badge"
                  className={`text-[11px] font-semibold shrink-0 ${roleBadgeClassName}`}
                >
                  {roleBadgeLabel}
                </Badge>
                {user.primaryCentreName && (
                  <span className="hidden lg:inline-flex items-center gap-1 whitespace-nowrap text-xs text-slate-500 shrink-0">
                    <MapPin className="h-3 w-3 text-slate-400" />
                    {user.primaryCentreName}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 truncate tabular-nums">
                {user.employeeCode} · {user.specialization ?? user.designation ?? user.email ?? "No email"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {DEMO_ENABLED && (
              <div ref={switcherRef} className="relative">
                <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1">
                  <span className="hidden xl:inline text-[11px] font-medium text-slate-500">
                    Demo Role
                  </span>
                  <button
                    id="demo-role-switcher"
                    type="button"
                    aria-label="Demo Role Switcher"
                    aria-expanded={switcherOpen}
                    disabled={switchingRole}
                    onClick={() => {
                      const next = !switcherOpen;
                      setSwitcherOpen(next);
                      if (next) {
                        setSwitchError(null);
                        refreshSwitchableUsers();
                      }
                    }}
                    className="inline-flex items-center gap-1.5 bg-transparent text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer disabled:opacity-50 max-w-[180px]"
                  >
                    <span className="truncate">{user.name}</span>
                    <ChevronDown className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                  </button>
                </div>

                {switcherOpen && (
                  <div
                    role="listbox"
                    aria-label="Switch Individual POV"
                    data-testid="demo-role-popover"
                    className="absolute right-0 top-full mt-1.5 w-80 sm:w-96 rounded-lg border border-slate-200 bg-white shadow-xl z-50 overflow-hidden"
                  >
                    <div className="p-2.5 border-b border-slate-100 space-y-2 bg-slate-50/70">
                      <div className="relative">
                        <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          autoFocus
                          aria-label="Search individual or role"
                          value={switcherSearch}
                          onChange={(e) => setSwitcherSearch(e.target.value)}
                          placeholder="Search name, role, centre, specialization..."
                          className="w-full rounded-md border border-slate-200 bg-white pl-8 pr-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none"
                        />
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {["ALL", ...CENTRE_GROUP_ORDER].map((group) => (
                          <button
                            key={group}
                            type="button"
                            onClick={() => setSwitcherGroupFilter(group)}
                            className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                              switcherGroupFilter === group
                                ? "bg-[#0F766E] text-white"
                                : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100"
                            }`}
                          >
                            {group === "ALL"
                              ? `All (${switchableUsers.length})`
                              : group.replace("IOI ", "")}
                          </button>
                        ))}
                      </div>
                      {switchError && (
                        <div
                          role="alert"
                          className="rounded border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-medium text-rose-700"
                        >
                          {switchError}
                        </div>
                      )}
                    </div>

                    <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                      {loadingSwitcherUsers && switchableUsers.length === 0 ? (
                        <div className="px-3 py-6 text-center text-xs text-slate-500">
                          Loading PW-IOI individuals...
                        </div>
                      ) : groupedSwitcherUsers.length === 0 ? (
                        <div className="px-3 py-6 text-center text-xs text-slate-500">
                          No matching members found.
                        </div>
                      ) : (
                        groupedSwitcherUsers.map(({ group, users }) => (
                          <div key={group} className="py-1">
                            <div className="sticky top-0 bg-slate-50/95 backdrop-blur px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-100">
                              {group} ({users.length})
                            </div>
                            <div className="py-0.5">
                              {users.map((u) => {
                                const isCurrent = u.id === user.id;
                                const roleLabel =
                                  u.roleDefinition?.name ??
                                  SYSTEM_ROLE_LABELS[u.systemRole];
                                return (
                                  <button
                                    key={u.id}
                                    type="button"
                                    role="option"
                                    aria-selected={isCurrent}
                                    disabled={switchingRole}
                                    data-testid={`pov-switch-${u.employeeCode}`}
                                    onClick={() => handleRoleSwitch(u.id)}
                                    className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left transition-colors cursor-pointer ${
                                      isCurrent
                                        ? "bg-[#F0FDFA] text-[#115E59]"
                                        : "hover:bg-slate-50 text-slate-800"
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5">
                                        <span className="text-xs font-medium truncate">
                                          {u.name}
                                        </span>
                                        <span className="font-mono text-[10px] text-slate-400 shrink-0">
                                          {u.employeeCode}
                                        </span>
                                      </div>
                                      <div className="flex items-center gap-1.5 text-[10px] text-slate-500 truncate">
                                        <span>{roleLabel}</span>
                                        {u.specialization && (
                                          <span>· {u.specialization}</span>
                                        )}
                                      </div>
                                    </div>
                                    {isCurrent && (
                                      <Check className="h-3.5 w-3.5 text-[#0F766E] shrink-0" />
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            <Link
              href="/alerts"
              aria-label="Open Alerts"
              data-testid="topbar-alert-bell"
              className="relative inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <Bell className="h-3.5 w-3.5 text-slate-600" />
              {bellCount > 0 && (
                <span
                  data-testid="topbar-alert-count"
                  className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white"
                >
                  {bellCount}
                </span>
              )}
              {activeLevel2Count > 0 && (
                <span
                  data-testid="topbar-level2-badge"
                  className="hidden sm:inline-flex items-center rounded bg-rose-100 border border-rose-200 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800"
                >
                  {activeLevel2Count} Level-2 Escalation
                </span>
              )}
            </Link>

            <Link
              href="/api/health"
              target="_blank"
              className="hidden sm:inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              Health
            </Link>

            <Separator orientation="vertical" className="h-5 hidden sm:block" />

            <Button
              variant="outline"
              size="sm"
              onClick={handleLogout}
              disabled={loggingOut}
              className="h-8 gap-1.5 text-xs text-slate-700 hover:text-rose-700 hover:border-rose-200 hover:bg-rose-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {loggingOut ? "Signing out..." : "Logout"}
              </span>
            </Button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
