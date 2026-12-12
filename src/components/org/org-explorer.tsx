"use client";

import React, { useMemo, useState } from "react";
import type { OrgUnitType, SystemRole } from "@prisma/client";
import {
  AlertTriangle,
  Building2,
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  FolderTree,
  Layers,
  Mail,
  MapPin,
  Pencil,
  Plus,
  ShieldCheck,
  Tags,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import type {
  OrgUnitCapacityMember,
  OrgUnitCapacityNode,
  UtilizationBand,
} from "@/lib/capacity";
import {
  isAcademicHead,
  isManagerialRole,
  SYSTEM_ROLE_BADGE_STYLES,
  SYSTEM_ROLE_LABELS,
} from "@/lib/permissions";
import { canManageMemberEmail, canManageUserSkills } from "@/lib/skills-auth";
import {
  AddOrgUnitModal,
  CreateRoleModal,
  EditOrgUnitModal,
  MemberFormModal,
  type DirectoryUserRecord,
  type RoleDefinitionRecord,
} from "@/components/org/org-modals";
import {
  ManageUserSkillsModal,
  type SkillCatalogOption,
} from "@/components/org/manage-user-skills-modal";
import { UtilizationDrilldownDrawer } from "@/components/org/utilization-drilldown-drawer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface PotentialLead {
  id: string;
  name: string;
  employeeCode: string;
  systemRole: SystemRole;
  designation: string | null;
}

interface OrgExplorerProps {
  initialRange: { startDate: string; endDate: string };
  defaultRange: { startDate: string; endDate: string };
  initialTree: OrgUnitCapacityNode[];
  initialMembersByUnitId: Record<string, OrgUnitCapacityMember[]>;
  initialDirectoryUsers: DirectoryUserRecord[];
  initialRoleDefinitions: RoleDefinitionRecord[];
  initialSkills?: SkillCatalogOption[];
  accessibleUserIds?: string[];
  centres: Array<{ id: string; code: string; name: string }>;
  potentialLeads: PotentialLead[];
  userRole: SystemRole;
  currentUserId: string;
}

const BAND_BADGE: Record<
  UtilizationBand,
  { label: string; className: string; barClass: string }
> = {
  UNDER_UTILIZED: {
    label: "Under-utilized",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
    barClass: "bg-emerald-500",
  },
  OPTIMAL: {
    label: "Optimal",
    className: "bg-sky-50 text-sky-700 border-sky-200",
    barClass: "bg-sky-500",
  },
  OVERLOADED: {
    label: "Overloaded",
    className: "bg-rose-50 text-rose-700 border-rose-200",
    barClass: "bg-rose-500",
  },
};

const TYPE_ICONS: Record<OrgUnitType, React.ComponentType<{ className?: string }>> = {
  ORGANIZATION: Building2,
  CENTRE: MapPin,
  VERTICAL: Layers,
  SUB_VERTICAL: FolderTree,
  DEPARTMENT: Layers,
  TEAM: Users,
  SUB_TEAM: FolderTree,
};

function shiftIsoDate(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function flattenNodes(nodes: OrgUnitCapacityNode[]): OrgUnitCapacityNode[] {
  const list: OrgUnitCapacityNode[] = [];
  for (const n of nodes) {
    list.push(n);
    list.push(...flattenNodes(n.children));
  }
  return list;
}

function collectExpandableIds(
  nodes: OrgUnitCapacityNode[],
  maxDepth?: number,
  depth = 0
): string[] {
  const ids: string[] = [];
  for (const node of nodes) {
    if (
      node.children.length > 0 &&
      (maxDepth === undefined || depth < maxDepth)
    ) {
      ids.push(node.id);
      ids.push(...collectExpandableIds(node.children, maxDepth, depth + 1));
    }
  }
  return ids;
}

function TreeRow({
  node,
  depth,
  selectedId,
  expandedIds,
  onSelect,
  onToggle,
}: {
  node: OrgUnitCapacityNode;
  depth: number;
  selectedId: string | null;
  expandedIds: Set<string>;
  onSelect: (id: string) => void;
  onToggle: (id: string) => void;
}) {
  const hasChildren = node.children.length > 0;
  const isExpanded = expandedIds.has(node.id);
  const isSelected = selectedId === node.id;
  const Icon = TYPE_ICONS[node.type];
  const bandStyle = BAND_BADGE[node.band];

  return (
    <div>
      <div
        role="button"
        tabIndex={0}
        onClick={() => onSelect(node.id)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect(node.id);
          }
        }}
        style={{ paddingLeft: `${depth * 14 + 8}px` }}
        className={`flex items-center justify-between gap-2 rounded-lg pr-2 py-1.5 text-left transition-colors cursor-pointer ${
          isSelected
            ? "bg-[#F0FDFA] text-[#115E59] ring-1 ring-teal-200"
            : "hover:bg-slate-50 text-slate-800"
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {hasChildren ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggle(node.id);
              }}
              aria-label={
                isExpanded ? `Collapse ${node.name}` : `Expand ${node.name}`
              }
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-slate-200/80 text-slate-500"
            >
              {isExpanded ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>
          ) : (
            <span className="h-5 w-5 shrink-0 flex items-center justify-center text-slate-300">
              •
            </span>
          )}
          <Icon className="h-3.5 w-3.5 shrink-0 text-slate-500" />
          <span className="text-xs font-medium truncate">{node.name}</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <span className="text-[10px] font-medium text-slate-500 bg-slate-100 rounded px-1.5 py-0.5">
            {node.headcount}
          </span>
          <Badge
            variant="outline"
            className={`text-[10px] font-semibold px-1.5 py-0 h-4 ${bandStyle.className}`}
          >
            {Math.round(node.plannedUtilizationPct)}%
          </Badge>
        </div>
      </div>

      {hasChildren && isExpanded && (
        <div className="border-l border-slate-200/80 ml-3.5">
          {node.children.map((child) => (
            <TreeRow
              key={child.id}
              node={child}
              depth={depth + 1}
              selectedId={selectedId}
              expandedIds={expandedIds}
              onSelect={onSelect}
              onToggle={onToggle}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function OrgExplorerClient({
  initialRange,
  defaultRange,
  initialTree,
  initialMembersByUnitId,
  initialDirectoryUsers,
  initialRoleDefinitions,
  initialSkills = [],
  accessibleUserIds = [],
  centres,
  potentialLeads,
  userRole,
  currentUserId,
}: OrgExplorerProps) {
  const [range, setRange] = useState(initialRange);
  const [tree, setTree] = useState<OrgUnitCapacityNode[]>(initialTree);
  const [membersByUnitId, setMembersByUnitId] = useState(initialMembersByUnitId);
  const [directoryUsers, setDirectoryUsers] = useState<DirectoryUserRecord[]>(
    initialDirectoryUsers
  );
  const [roleDefinitions, setRoleDefinitions] = useState<RoleDefinitionRecord[]>(
    initialRoleDefinitions
  );
  const [skillsCatalog, setSkillsCatalog] =
    useState<SkillCatalogOption[]>(initialSkills);
  const [editingSkillsUser, setEditingSkillsUser] =
    useState<DirectoryUserRecord | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialTree[0]?.id ?? null
  );
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set(collectExpandableIds(initialTree, 2))
  );
  const [memberViewTab, setMemberViewTab] = useState<
    "unit" | "directory" | "roles"
  >("unit");
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);

  // Modals
  const [showAddUnitModal, setShowAddUnitModal] = useState(false);
  const [showCreateRoleModal, setShowCreateRoleModal] = useState(false);
  const [editingUnit, setEditingUnit] = useState<OrgUnitCapacityNode | null>(null);
  const [showAddMemberModal, setShowAddMemberModal] = useState(false);
  const [editingMember, setEditingMember] = useState<DirectoryUserRecord | null>(
    null
  );
  const [removingUserId, setRemovingUserId] = useState<string | null>(null);
  const [deletingRoleId, setDeletingRoleId] = useState<string | null>(null);
  const [confirmRemoveUser, setConfirmRemoveUser] =
    useState<DirectoryUserRecord | null>(null);
  const [drilldownUserId, setDrilldownUserId] = useState<string | null>(null);

  const flatUnits = useMemo(() => flattenNodes(tree), [tree]);
  const selectedNode = useMemo(
    () => flatUnits.find((u) => u.id === selectedId) ?? flatUnits[0] ?? null,
    [flatUnits, selectedId]
  );
  const selectedMembers = useMemo(
    () => (selectedNode ? membersByUnitId[selectedNode.id] ?? [] : []),
    [membersByUnitId, selectedNode]
  );

  const directoryById = useMemo(
    () => new Map(directoryUsers.map((u) => [u.id, u])),
    [directoryUsers]
  );

  const isHead = isAcademicHead(userRole);
  const canManageMembers = isHead;
  const canManageAnySkills = isHead || isManagerialRole(userRole);

  const dynamicManagerPool = useMemo(() => {
    const merged = new Map<string, PotentialLead>();
    for (const p of potentialLeads) merged.set(p.id, p);
    for (const u of directoryUsers) {
      merged.set(u.id, {
        id: u.id,
        name: u.name,
        employeeCode: u.employeeCode,
        systemRole: u.systemRole,
        designation: u.designation,
      });
    }
    return Array.from(merged.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
  }, [potentialLeads, directoryUsers]);

  async function refreshAll(
    startDate = range.startDate,
    endDate = range.endDate
  ) {
    setLoading(true);
    try {
      const [orgRes, usersRes, rolesRes, skillsRes] = await Promise.all([
        fetch(
          `/api/org-units?startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}`,
          { cache: "no-store" }
        ),
        fetch("/api/users", { cache: "no-store" }),
        fetch("/api/roles", { cache: "no-store" }),
        fetch("/api/skills", { cache: "no-store" }),
      ]);

      if (orgRes.ok) {
        const data = await orgRes.json();
        setRange(data.range);
        setTree(data.tree);
        setMembersByUnitId(data.membersByUnitId);
      } else {
        const err = await orgRes.json().catch(() => ({}));
        setFeedback({
          kind: "error",
          message: err.error ?? "Failed to load organization capacity",
        });
      }

      if (usersRes.ok) {
        const uData = await usersRes.json();
        setDirectoryUsers(uData.users ?? []);
      }

      if (rolesRes.ok) {
        const rData = await rolesRes.json();
        setRoleDefinitions(rData.roles ?? []);
      }

      if (skillsRes.ok) {
        const sData = await skillsRes.json();
        setSkillsCatalog(sData.skills ?? []);
      }
    } catch {
      setFeedback({
        kind: "error",
        message: "Network error refreshing organization data",
      });
    } finally {
      setLoading(false);
    }
  }

  async function handleDeleteRole(roleDef: RoleDefinitionRecord) {
    setDeletingRoleId(roleDef.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/roles/${roleDef.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          kind: "error",
          message: data.error ?? "Failed to delete role",
        });
        return;
      }
      setFeedback({
        kind: "success",
        message: `Removed custom role "${roleDef.name}".`,
      });
      await refreshAll();
    } finally {
      setDeletingRoleId(null);
    }
  }

  function handleShiftWeek(deltaDays: number) {
    refreshAll(
      shiftIsoDate(range.startDate, deltaDays),
      shiftIsoDate(range.endDate, deltaDays)
    );
  }

  function toggleNode(id: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleRemoveMember(target: DirectoryUserRecord) {
    setRemovingUserId(target.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/users/${target.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          kind: "error",
          message: data.error ?? "Failed to remove member",
        });
        return;
      }
      setConfirmRemoveUser(null);
      setFeedback({
        kind: "success",
        message:
          data.mode === "deleted"
            ? `Removed ${target.name} from organization.`
            : `Offboarded ${target.name} (historical records preserved).`,
      });
      await refreshAll();
    } finally {
      setRemovingUserId(null);
    }
  }

  const isCurrentWeek =
    range.startDate === defaultRange.startDate &&
    range.endDate === defaultRange.endDate;

  return (
    <div className="space-y-6">
      {/* Header & Week Selector */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Organisation &amp; Capacity Explorer
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            PW-IOI 4-Centre hierarchy, reporting lines, redesign controls &amp;
            matrix capacity roll-ups
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-1 shadow-xs">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={loading}
              onClick={() => handleShiftWeek(-7)}
              className="h-7 px-2 text-xs"
            >
              <ChevronLeft className="h-3.5 w-3.5 mr-1" />
              Prev Week
            </Button>
            <div className="flex items-center gap-1.5 px-3 text-xs font-semibold text-slate-800">
              <CalendarRange className="h-3.5 w-3.5 text-[#0F766E]" />
              <span data-testid="selected-week-range">
                {range.startDate} to {range.endDate}
              </span>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={loading}
              onClick={() => handleShiftWeek(7)}
              className="h-7 px-2 text-xs"
            >
              Next Week
              <ChevronRight className="h-3.5 w-3.5 ml-1" />
            </Button>
          </div>

          {!isCurrentWeek && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading}
              onClick={() =>
                refreshAll(defaultRange.startDate, defaultRange.endDate)
              }
              className="h-9 text-xs"
            >
              Current Week
            </Button>
          )}

          {isHead && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowCreateRoleModal(true)}
                data-testid="open-create-role-btn"
                className="h-9 text-xs gap-1.5"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-[#0F766E]" />
                Create New Role
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowAddUnitModal(true)}
                data-testid="open-add-unit-btn"
                className="h-9 text-xs gap-1.5"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Vertical / Sub-Vertical
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => setShowAddMemberModal(true)}
                data-testid="open-add-member-btn"
                className="h-9 bg-[#0F766E] hover:bg-[#115E59] text-white text-xs gap-1.5"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Add Member
              </Button>
            </>
          )}
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-lg border px-4 py-2.5 text-xs font-medium ${
            feedback.kind === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-700"
          }`}
        >
          {feedback.message}
        </div>
      )}

      {/* Split Layout: Left Org Tree + Right Rollup & Member Management */}
      <div className="grid gap-6 lg:grid-cols-12 items-start">
        <Card className="lg:col-span-4 border-slate-200 shadow-xs">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-sm font-semibold text-slate-900">
                Org Hierarchy ({flatUnits.length})
              </CardTitle>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setExpandedIds(new Set(collectExpandableIds(tree)))
                  }
                  className="h-6 px-2 text-[11px] text-slate-600"
                >
                  Expand All
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setExpandedIds(new Set(collectExpandableIds(tree, 1)))
                  }
                  className="h-6 px-2 text-[11px] text-slate-600"
                >
                  Collapse
                </Button>
              </div>
            </div>
            <CardDescription className="text-xs">
              Click any Centre, Vertical, or Team to inspect or redesign
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-0 space-y-1 max-h-[680px] overflow-y-auto">
            {tree.map((root) => (
              <TreeRow
                key={root.id}
                node={root}
                depth={0}
                selectedId={selectedNode?.id ?? null}
                expandedIds={expandedIds}
                onSelect={(id) => {
                  setSelectedId(id);
                  setMemberViewTab("unit");
                }}
                onToggle={toggleNode}
              />
            ))}
          </CardContent>
        </Card>

        {/* Right Panel */}
        <div className="lg:col-span-8 space-y-5">
          {selectedNode ? (
            <>
              <Card className="border-slate-200 shadow-xs">
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <CardTitle className="text-base font-semibold text-slate-900">
                          {selectedNode.name}
                        </CardTitle>
                        <Badge
                          variant="outline"
                          className="font-mono text-[11px] text-slate-600"
                        >
                          {selectedNode.code}
                        </Badge>
                        <Badge
                          variant="secondary"
                          className="text-[11px] bg-slate-100 text-slate-700"
                        >
                          {selectedNode.type}
                        </Badge>
                      </div>
                      <CardDescription className="text-xs mt-1">
                        {selectedNode.description ?? "Organizational delivery unit"}
                        {selectedNode.leadName
                          ? ` · Lead / HOD: ${selectedNode.leadName}`
                          : ""}
                      </CardDescription>
                    </div>

                    <div className="flex items-center gap-2">
                      <Badge
                        variant="outline"
                        className={`text-xs font-semibold px-2.5 py-1 ${BAND_BADGE[selectedNode.band].className}`}
                      >
                        {BAND_BADGE[selectedNode.band].label} (
                        {selectedNode.plannedUtilizationPct.toFixed(1)}%)
                      </Badge>
                      {isHead && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          data-testid="redesign-unit-btn"
                          onClick={() => setEditingUnit(selectedNode)}
                          className="h-8 text-xs gap-1"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Redesign / Edit
                        </Button>
                      )}
                    </div>
                  </div>
                </CardHeader>

                <CardContent>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <div className="rounded-lg border border-slate-200/90 bg-slate-50/70 p-3 transition-colors hover:border-slate-300">
                      <div className="text-[11px] font-medium text-slate-500">
                        Available Capacity
                      </div>
                      <div className="text-lg font-bold text-slate-900 mt-1 tabular-nums">
                        {selectedNode.availableHours.toFixed(1)}h
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                        Std {selectedNode.standardHours.toFixed(1)}h −{" "}
                        {(
                          selectedNode.holidayHours +
                          selectedNode.approvedLeaveHours
                        ).toFixed(1)}
                        h off
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200/90 bg-slate-50/70 p-3 transition-colors hover:border-slate-300">
                      <div className="text-[11px] font-medium text-slate-500">
                        Planned Hours
                      </div>
                      <div className="text-lg font-bold text-slate-900 mt-1 tabular-nums">
                        {selectedNode.plannedHours.toFixed(1)}h
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Active pro-rated task load
                      </div>
                    </div>

                    <div
                      className={`rounded-lg border p-3 transition-colors ${
                        selectedNode.actualUtilizationPct > 100
                          ? "border-rose-200 bg-rose-50/70"
                          : "border-slate-200/90 bg-slate-50/70 hover:border-slate-300"
                      }`}
                    >
                      <div className="text-[11px] font-medium text-slate-500">
                        Actual Logged Hours
                      </div>
                      <div
                        className={`text-lg font-bold mt-1 tabular-nums ${
                          selectedNode.actualUtilizationPct > 100
                            ? "text-rose-700"
                            : "text-slate-900"
                        }`}
                      >
                        {selectedNode.actualHours.toFixed(1)}h
                      </div>
                      <div
                        className={`text-[11px] mt-0.5 tabular-nums ${
                          selectedNode.actualUtilizationPct > 100
                            ? "font-semibold text-rose-700"
                            : "text-slate-500"
                        }`}
                      >
                        {selectedNode.actualUtilizationPct.toFixed(1)}% of
                        available
                      </div>
                    </div>

                    <div
                      className={`rounded-lg border p-3 transition-colors ${
                        selectedNode.plannedUtilizationPct > 100
                          ? "border-rose-200 bg-rose-50/70"
                          : "border-slate-200/90 bg-slate-50/70 hover:border-slate-300"
                      }`}
                    >
                      <div className="text-[11px] font-medium text-slate-500">
                        Avg Utilization
                      </div>
                      <div
                        className={`text-lg font-bold mt-1 tabular-nums ${
                          selectedNode.plannedUtilizationPct > 100
                            ? "text-rose-700"
                            : "text-slate-900"
                        }`}
                      >
                        {selectedNode.plannedUtilizationPct.toFixed(1)}%
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                        {selectedNode.headcount} weighted member
                        {selectedNode.headcount === 1 ? "" : "s"}
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Member Capacity & Management Card */}
              <Card className="border-slate-200 shadow-xs">
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle className="text-sm font-semibold text-slate-900">
                        Members, Role Architecture &amp; Reporting Lines
                      </CardTitle>
                      <CardDescription className="text-xs">
                        {memberViewTab === "unit"
                          ? `Matrix allocations weighted for ${selectedNode.name}`
                          : memberViewTab === "directory"
                            ? `Full active directory (${directoryUsers.length} scoped users)`
                            : `Hierarchical PW-IOI role definitions (${roleDefinitions.length} roles)`}
                      </CardDescription>
                    </div>

                    <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100/80 p-0.5">
                      <button
                        type="button"
                        onClick={() => setMemberViewTab("unit")}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-all duration-150 cursor-pointer ${
                          memberViewTab === "unit"
                            ? "bg-white text-[#0F766E] font-semibold shadow-2xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        Unit Members ({selectedMembers.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setMemberViewTab("directory")}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-all duration-150 cursor-pointer ${
                          memberViewTab === "directory"
                            ? "bg-white text-[#0F766E] font-semibold shadow-2xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        Directory ({directoryUsers.length})
                      </button>
                      <button
                        type="button"
                        data-testid="role-architecture-tab"
                        onClick={() => setMemberViewTab("roles")}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-all duration-150 cursor-pointer ${
                          memberViewTab === "roles"
                            ? "bg-white text-[#0F766E] font-semibold shadow-2xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        Role Architecture ({roleDefinitions.length})
                      </button>
                    </div>
                  </div>
                </CardHeader>

                <CardContent>
                  {memberViewTab === "unit" ? (
                    selectedMembers.length === 0 ? (
                      <div className="py-8 text-center text-sm text-slate-500">
                        No team members assigned to this unit yet.
                      </div>
                    ) : (
                      <div className="rounded-lg border border-slate-200 overflow-x-auto">
                        <Table>
                          <TableHeader className="bg-slate-50/80">
                            <TableRow>
                              <TableHead>Name &amp; Reporting Line</TableHead>
                              <TableHead>Role</TableHead>
                              <TableHead>Skills</TableHead>
                              <TableHead className="text-right">Alloc %</TableHead>
                              <TableHead className="text-right">Avail Hrs</TableHead>
                              <TableHead className="text-right">Planned</TableHead>
                              <TableHead className="text-right">Actual</TableHead>
                              <TableHead className="w-[125px]">Util</TableHead>
                              {canManageAnySkills && (
                                <TableHead className="text-right">
                                  Actions
                                </TableHead>
                              )}
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {selectedMembers.map((m) => {
                              const bandStyle = BAND_BADGE[m.band];
                              const barWidth = Math.min(
                                100,
                                Math.max(0, m.plannedUtilizationPct)
                              );
                              const isMatrixSplit = m.allocationPercent < 100;
                              const dirUser = directoryById.get(m.userId);
                              const canModifyRow =
                                canManageMembers &&
                                m.userId !== currentUserId &&
                                (isHead || m.role !== "ACADEMIC_HEAD");
                              const canEditSkillsRow =
                                Boolean(dirUser) &&
                                canManageUserSkills(
                                  { id: currentUserId, systemRole: userRole },
                                  {
                                    id: m.userId,
                                    systemRole: m.role,
                                    managerId: dirUser?.managerId ?? null,
                                  },
                                  accessibleUserIds
                                );
                              const canEditEmailRow =
                                Boolean(dirUser) &&
                                canManageMemberEmail(
                                  { id: currentUserId, systemRole: userRole },
                                  {
                                    id: m.userId,
                                    systemRole: m.role,
                                    managerId: dirUser?.managerId ?? null,
                                  },
                                  accessibleUserIds
                                );

                              return (
                                <TableRow key={m.userId}>
                                  <TableCell>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setDrilldownUserId(m.userId)
                                      }
                                      className="text-left font-medium text-[#0F766E] hover:text-[#115E59] hover:underline text-xs cursor-pointer"
                                    >
                                      {m.name}
                                    </button>
                                    <div className="text-[11px] text-slate-500">
                                      {m.employeeCode} ·{" "}
                                      {m.designation ?? m.primaryCentreName ?? "PW-IOI"}
                                    </div>
                                    {dirUser && (
                                      <div className="text-[10px] mt-0.5">
                                        {dirUser.email ? (
                                          <span className="text-slate-500 font-mono">
                                            {dirUser.email}
                                          </span>
                                        ) : (
                                          <span className="inline-flex items-center rounded bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800 border border-amber-200">
                                            No email configured
                                          </span>
                                        )}
                                      </div>
                                    )}
                                    {m.managerName && (
                                      <div className="text-[10px] text-[#0F766E] font-medium">
                                        Reports to: {m.managerName}
                                      </div>
                                    )}
                                  </TableCell>
                                  <TableCell>
                                    <Badge
                                      variant="outline"
                                      className={`text-[10px] font-medium ${SYSTEM_ROLE_BADGE_STYLES[m.role]}`}
                                    >
                                      {dirUser?.roleDefinition?.name ??
                                        SYSTEM_ROLE_LABELS[m.role]}
                                    </Badge>
                                    {dirUser?.specialization && (
                                      <div className="text-[10px] text-slate-500 mt-0.5">
                                        {dirUser.specialization}
                                      </div>
                                    )}
                                  </TableCell>
                                  <TableCell>
                                    <div
                                      data-testid={`skills-cell-${m.employeeCode}`}
                                      className="flex flex-wrap gap-1 max-w-[220px]"
                                    >
                                      {dirUser?.skills &&
                                      dirUser.skills.length > 0 ? (
                                        dirUser.skills.map((us) => (
                                          <Badge
                                            key={us.skillId}
                                            variant="secondary"
                                            className="bg-[#F0FDFA] text-[#115E59] border border-teal-200/80 text-[10px] font-medium"
                                          >
                                            {us.skill.name} · {us.proficiency}/5
                                          </Badge>
                                        ))
                                      ) : (
                                        <span className="text-[11px] text-slate-400">
                                          No skills
                                        </span>
                                      )}
                                    </div>
                                  </TableCell>
                                  <TableCell className="text-right font-mono text-xs">
                                    {m.allocationPercent}%
                                  </TableCell>
                                  <TableCell className="text-right text-xs font-semibold text-slate-900">
                                    {m.weightedAvailableHours.toFixed(1)}h
                                    {isMatrixSplit && (
                                      <div className="text-[10px] font-normal text-slate-400">
                                        ({m.availableHours.toFixed(1)}h full)
                                      </div>
                                    )}
                                  </TableCell>
                                  <TableCell className="text-right text-xs text-slate-700">
                                    {m.weightedPlannedHours.toFixed(1)}h
                                  </TableCell>
                                  <TableCell className="text-right text-xs">
                                    <span
                                      className={
                                        m.actualUtilizationPct > 100
                                          ? "font-semibold text-rose-700"
                                          : m.weightedActualHours > 0
                                            ? "font-semibold text-[#0F766E]"
                                            : "text-slate-400"
                                      }
                                    >
                                      {m.weightedActualHours.toFixed(1)}h
                                    </span>
                                    {m.actualUtilizationPct > 100 && (
                                      <div className="text-[10px] font-semibold text-rose-600">
                                        {m.actualUtilizationPct.toFixed(0)}%
                                      </div>
                                    )}
                                  </TableCell>
                                  <TableCell>
                                    <div className="space-y-1">
                                      <div className="flex items-center justify-between text-[11px]">
                                        <span
                                          className={`font-semibold ${
                                            m.plannedUtilizationPct > 100
                                              ? "text-rose-700"
                                              : "text-slate-800"
                                          }`}
                                        >
                                          {m.plannedUtilizationPct.toFixed(0)}%
                                        </span>
                                        {m.band === "OVERLOADED" && (
                                          <AlertTriangle className="h-3 w-3 text-rose-500" />
                                        )}
                                        {m.band === "OPTIMAL" && (
                                          <Clock className="h-3 w-3 text-sky-500" />
                                        )}
                                      </div>
                                      <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                                        <div
                                          className={`h-full rounded-full ${bandStyle.barClass}`}
                                          style={{ width: `${barWidth}%` }}
                                        />
                                      </div>
                                    </div>
                                  </TableCell>
                                  {canManageAnySkills && (
                                    <TableCell className="text-right">
                                      {dirUser && (
                                        <div className="inline-flex items-center gap-1">
                                          {canEditSkillsRow && (
                                            <Button
                                              type="button"
                                              variant="outline"
                                              size="sm"
                                              aria-label={`Edit skills for ${m.name}`}
                                              data-testid={`edit-skills-${m.employeeCode}`}
                                              onClick={() =>
                                                setEditingSkillsUser(dirUser)
                                              }
                                              className="h-7 px-2 text-[11px] gap-1 text-[#0F766E] border-teal-200 hover:bg-[#F0FDFA]"
                                            >
                                              <Tags className="h-3 w-3" />
                                              Skills
                                            </Button>
                                          )}
                                          {canManageMembers ? (
                                            <Button
                                              type="button"
                                              variant="ghost"
                                              size="sm"
                                              aria-label={`Edit ${m.name}`}
                                              data-testid={`edit-member-${m.employeeCode}`}
                                              onClick={() =>
                                                setEditingMember(dirUser)
                                              }
                                              className="h-7 px-2 text-xs text-slate-600 hover:text-[#0F766E]"
                                            >
                                              <Pencil className="h-3.5 w-3.5" />
                                            </Button>
                                          ) : canEditEmailRow ? (
                                            <Button
                                              type="button"
                                              variant="outline"
                                              size="sm"
                                              aria-label={`Edit email for ${m.name}`}
                                              data-testid={`edit-email-${m.employeeCode}`}
                                              onClick={() =>
                                                setEditingMember(dirUser)
                                              }
                                              className="h-7 px-2 text-[11px] gap-1 text-slate-700 border-slate-200 hover:bg-slate-50"
                                            >
                                              <Mail className="h-3 w-3" />
                                              Email
                                            </Button>
                                          ) : null}
                                          {canModifyRow && (
                                            <Button
                                              type="button"
                                              variant="ghost"
                                              size="sm"
                                              aria-label={`Remove ${m.name}`}
                                              onClick={() =>
                                                setConfirmRemoveUser(dirUser)
                                              }
                                              className="h-7 px-2 text-xs text-slate-500 hover:text-rose-700 hover:bg-rose-50"
                                            >
                                              <Trash2 className="h-3.5 w-3.5" />
                                            </Button>
                                          )}
                                        </div>
                                      )}
                                    </TableCell>
                                  )}
                                </TableRow>
                              );
                            })}
                          </TableBody>
                        </Table>
                      </div>
                    )
                  ) : memberViewTab === "directory" ? (
                    <div className="rounded-lg border border-slate-200 overflow-x-auto">
                      <Table>
                        <TableHeader className="bg-slate-50/80">
                          <TableRow>
                            <TableHead>Member &amp; Specialization</TableHead>
                            <TableHead>Centre</TableHead>
                            <TableHead>Reports To</TableHead>
                            <TableHead>Skills</TableHead>
                            <TableHead>Vertical Allocations</TableHead>
                            {canManageAnySkills && (
                              <TableHead className="text-right">
                                Actions
                              </TableHead>
                            )}
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {directoryUsers.map((u) => {
                            const canModify =
                              canManageMembers &&
                              u.id !== currentUserId &&
                              (isHead || u.systemRole !== "ACADEMIC_HEAD");
                            const canEditUserSkills = canManageUserSkills(
                              { id: currentUserId, systemRole: userRole },
                              {
                                id: u.id,
                                systemRole: u.systemRole,
                                managerId: u.managerId,
                              },
                              accessibleUserIds
                            );
                            const canEditEmailDir = canManageMemberEmail(
                              { id: currentUserId, systemRole: userRole },
                              {
                                id: u.id,
                                systemRole: u.systemRole,
                                managerId: u.managerId,
                              },
                              accessibleUserIds
                            );
                            return (
                              <TableRow key={u.id}>
                                <TableCell>
                                  <button
                                    type="button"
                                    onClick={() => setDrilldownUserId(u.id)}
                                    className="text-left text-xs font-medium text-[#0F766E] hover:text-[#115E59] hover:underline cursor-pointer"
                                  >
                                    {u.name}
                                  </button>
                                  <div className="text-[11px] text-slate-500">
                                    {u.employeeCode} ·{" "}
                                    {u.roleDefinition?.name ??
                                      u.designation ??
                                      SYSTEM_ROLE_LABELS[u.systemRole]}
                                  </div>
                                  <div className="text-[10px] mt-0.5">
                                    {u.email ? (
                                      <span className="text-slate-500 font-mono">
                                        {u.email}
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center rounded bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800 border border-amber-200">
                                        No email configured
                                      </span>
                                    )}
                                  </div>
                                  {u.specialization && (
                                    <div className="text-[10px] text-[#0F766E] font-medium">
                                      Track / Spec: {u.specialization}
                                    </div>
                                  )}
                                </TableCell>
                                <TableCell className="text-xs text-slate-600">
                                  {u.primaryCentre?.name ?? "Org"}
                                </TableCell>
                                <TableCell className="text-xs text-slate-700">
                                  {u.manager ? u.manager.name : "—"}
                                </TableCell>
                                <TableCell>
                                  <div
                                    data-testid={`dir-skills-cell-${u.employeeCode}`}
                                    className="flex flex-wrap gap-1 max-w-[220px]"
                                  >
                                    {u.skills && u.skills.length > 0 ? (
                                      u.skills.map((us) => (
                                        <Badge
                                          key={us.skillId}
                                          variant="secondary"
                                          className="bg-[#F0FDFA] text-[#115E59] border border-teal-200/80 text-[10px]"
                                        >
                                          {us.skill.name} · {us.proficiency}/5
                                        </Badge>
                                      ))
                                    ) : (
                                      <span className="text-[11px] text-slate-400">
                                        No skills
                                      </span>
                                    )}
                                  </div>
                                </TableCell>
                                <TableCell>
                                  <div className="flex flex-wrap gap-1">
                                    {u.memberships.map((m) => (
                                      <Badge
                                        key={m.id}
                                        variant="secondary"
                                        className="text-[10px]"
                                      >
                                        {m.orgUnit.name} · {m.allocationPercent}%
                                      </Badge>
                                    ))}
                                  </div>
                                </TableCell>
                                {canManageAnySkills && (
                                  <TableCell className="text-right">
                                    <div className="inline-flex items-center gap-1">
                                      {canEditUserSkills && (
                                        <Button
                                          type="button"
                                          variant="outline"
                                          size="sm"
                                          aria-label={`Edit skills for ${u.name}`}
                                          data-testid={`dir-edit-skills-${u.employeeCode}`}
                                          onClick={() => setEditingSkillsUser(u)}
                                          className="h-7 px-2 text-[11px] gap-1 text-[#0F766E] border-teal-200 hover:bg-[#F0FDFA]"
                                        >
                                          <Tags className="h-3 w-3" />
                                          Skills
                                        </Button>
                                      )}
                                      {canManageMembers ? (
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="sm"
                                          aria-label={`Edit ${u.name}`}
                                          data-testid={`dir-edit-member-${u.employeeCode}`}
                                          onClick={() => setEditingMember(u)}
                                          className="h-7 px-2 text-xs"
                                        >
                                          <Pencil className="h-3.5 w-3.5" />
                                        </Button>
                                      ) : canEditEmailDir ? (
                                        <Button
                                          type="button"
                                          variant="outline"
                                          size="sm"
                                          aria-label={`Edit email for ${u.name}`}
                                          data-testid={`dir-edit-email-${u.employeeCode}`}
                                          onClick={() => setEditingMember(u)}
                                          className="h-7 px-2 text-[11px] gap-1"
                                        >
                                          <Mail className="h-3 w-3" />
                                          Email
                                        </Button>
                                      ) : null}
                                      {canModify && (
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="sm"
                                          aria-label={`Remove ${u.name}`}
                                          onClick={() => setConfirmRemoveUser(u)}
                                          className="h-7 px-2 text-xs text-rose-600 hover:bg-rose-50"
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </Button>
                                      )}
                                    </div>
                                  </TableCell>
                                )}
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-slate-200 overflow-x-auto">
                      <Table>
                        <TableHeader className="bg-slate-50/80">
                          <TableRow>
                            <TableHead>Role Definition</TableHead>
                            <TableHead>Permission Tier</TableHead>
                            <TableHead>Reports To (Parent Role)</TableHead>
                            <TableHead>Track / Specialization</TableHead>
                            <TableHead className="text-right">Members</TableHead>
                            {isHead && (
                              <TableHead className="text-right">Actions</TableHead>
                            )}
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {roleDefinitions.map((r) => (
                            <TableRow key={r.id}>
                              <TableCell>
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-semibold text-slate-900">
                                    {r.name}
                                  </span>
                                  <Badge
                                    variant="outline"
                                    className="font-mono text-[10px] text-slate-500"
                                  >
                                    {r.code}
                                  </Badge>
                                  {r.isSystem ? (
                                    <Badge
                                      variant="secondary"
                                      className="text-[10px] bg-slate-100 text-slate-600"
                                    >
                                      System
                                    </Badge>
                                  ) : (
                                    <Badge
                                      variant="outline"
                                      className="text-[10px] bg-[#F0FDFA] text-[#0F766E] border-teal-200"
                                    >
                                      Custom
                                    </Badge>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell>
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] font-medium ${SYSTEM_ROLE_BADGE_STYLES[r.basePermission]}`}
                                >
                                  {SYSTEM_ROLE_LABELS[r.basePermission]}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-xs text-slate-700">
                                {r.parentRole ? r.parentRole.name : "Top-Level"}
                              </TableCell>
                              <TableCell className="text-xs text-slate-600">
                                {[r.departmentOrTrack, r.specialization]
                                  .filter(Boolean)
                                  .join(" · ") || "—"}
                              </TableCell>
                              <TableCell className="text-right text-xs font-semibold text-slate-800">
                                {r._count.users}
                              </TableCell>
                              {isHead && (
                                <TableCell className="text-right">
                                  {!r.isSystem &&
                                  r._count.users === 0 &&
                                  r._count.childRoles === 0 ? (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      aria-label={`Delete role ${r.name}`}
                                      disabled={deletingRoleId === r.id}
                                      onClick={() => handleDeleteRole(r)}
                                      className="h-7 px-2 text-xs text-rose-600 hover:bg-rose-50"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  ) : (
                                    <span className="text-[11px] text-slate-400">
                                      In use
                                    </span>
                                  )}
                                </TableCell>
                              )}
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </CardContent>
              </Card>
            </>
          ) : (
            <Card className="border-slate-200 shadow-xs">
              <CardContent className="py-12 text-center text-sm text-slate-500">
                No accessible OrgUnits found for your account.
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* Modals */}
      {showCreateRoleModal && isHead && (
        <CreateRoleModal
          roleDefinitions={roleDefinitions}
          onClose={() => setShowCreateRoleModal(false)}
          onCreated={async () => {
            setShowCreateRoleModal(false);
            setMemberViewTab("roles");
            setFeedback({
              kind: "success",
              message: "New custom role created and ready for member assignment.",
            });
            await refreshAll();
          }}
        />
      )}

      {showAddUnitModal && isHead && (
        <AddOrgUnitModal
          flatUnits={flatUnits}
          potentialLeads={dynamicManagerPool}
          defaultParentId={selectedNode?.id ?? flatUnits[0]?.id ?? ""}
          onClose={() => setShowAddUnitModal(false)}
          onCreated={async (newUnitId, parentId) => {
            setShowAddUnitModal(false);
            setFeedback({
              kind: "success",
              message: "New OrgUnit created and added to hierarchy.",
            });
            await refreshAll();
            setExpandedIds((prev) => new Set([...prev, parentId]));
            setSelectedId(newUnitId);
          }}
        />
      )}

      {editingUnit && isHead && (
        <EditOrgUnitModal
          unit={editingUnit}
          flatUnits={flatUnits}
          potentialLeads={dynamicManagerPool}
          onClose={() => setEditingUnit(null)}
          onUpdated={async (unitId, nextParentId) => {
            setEditingUnit(null);
            setFeedback({
              kind: "success",
              message: "Hierarchy unit redesigned and saved.",
            });
            await refreshAll();
            if (nextParentId) {
              setExpandedIds((prev) => new Set([...prev, nextParentId]));
            }
            setSelectedId(unitId);
          }}
          onDeleted={async () => {
            setEditingUnit(null);
            setFeedback({
              kind: "success",
              message: "OrgUnit deleted cleanly.",
            });
            setSelectedId(tree[0]?.id ?? null);
            await refreshAll();
          }}
        />
      )}

      {showAddMemberModal && isHead && (
        <MemberFormModal
          mode="create"
          defaultOrgUnitId={selectedNode?.id ?? flatUnits[0]?.id ?? ""}
          flatUnits={flatUnits}
          centres={centres}
          managers={dynamicManagerPool}
          roleDefinitions={roleDefinitions}
          actorRole={userRole}
          onClose={() => setShowAddMemberModal(false)}
          onSaved={async () => {
            setShowAddMemberModal(false);
            setFeedback({
              kind: "success",
              message: "Member added with reporting line and allocations.",
            });
            await refreshAll();
          }}
        />
      )}

      {editingMember &&
        (canManageMembers ||
          canManageMemberEmail(
            { id: currentUserId, systemRole: userRole },
            {
              id: editingMember.id,
              systemRole: editingMember.systemRole,
              managerId: editingMember.managerId,
            },
            accessibleUserIds
          )) && (
        <MemberFormModal
          mode="edit"
          emailOnly={!canManageMembers}
          initialUser={editingMember}
          defaultOrgUnitId={selectedNode?.id ?? flatUnits[0]?.id ?? ""}
          flatUnits={flatUnits}
          centres={centres}
          managers={dynamicManagerPool}
          roleDefinitions={roleDefinitions}
          actorRole={userRole}
          onClose={() => setEditingMember(null)}
          onSaved={async (saved) => {
            setEditingMember(null);
            setFeedback({
              kind: "success",
              message: saved
                ? saved.email
                  ? `Updated ${saved.name} (${saved.email}).`
                  : `Cleared email for ${saved.name}. Task assignments to them will trigger EMAIL_NOT_FOUND.`
                : "Member details and allocations updated.",
            });
            await refreshAll();
          }}
        />
      )}

      {confirmRemoveUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Remove Member"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]"
        >
          <Card className="w-full max-w-sm border-slate-200 bg-white shadow-xl">
            <CardHeader>
              <CardTitle className="text-base font-semibold text-slate-900">
                Remove / Offboard Member
              </CardTitle>
              <CardDescription className="text-xs">
                Remove{" "}
                <span className="font-semibold text-slate-900">
                  {confirmRemoveUser.name}
                </span>{" "}
                ({confirmRemoveUser.employeeCode})? Active tasks will be
                unassigned and direct reports re-parented safely.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setConfirmRemoveUser(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={removingUserId === confirmRemoveUser.id}
                onClick={() => handleRemoveMember(confirmRemoveUser)}
              >
                {removingUserId === confirmRemoveUser.id
                  ? "Removing..."
                  : "Confirm Remove"}
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {editingSkillsUser && (
        <ManageUserSkillsModal
          key={editingSkillsUser.id}
          user={directoryById.get(editingSkillsUser.id) ?? editingSkillsUser}
          allSkills={skillsCatalog}
          onSkillsCatalogChange={setSkillsCatalog}
          onClose={() => setEditingSkillsUser(null)}
          onUpdated={async () => {
            setFeedback({
              kind: "success",
              message: `Updated skill tags for ${editingSkillsUser.name}.`,
            });
            await refreshAll();
          }}
        />
      )}

      <UtilizationDrilldownDrawer
        userId={drilldownUserId}
        startDate={range.startDate}
        endDate={range.endDate}
        onClose={() => setDrilldownUserId(null)}
      />
    </div>
  );
}
