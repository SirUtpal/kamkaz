"use client";

import React, { useState } from "react";
import type { OrgUnitType, SystemRole } from "@prisma/client";
import { Plus, Trash2, X } from "lucide-react";
import type { OrgUnitCapacityNode } from "@/lib/capacity";
import { SYSTEM_ROLE_LABELS } from "@/lib/permissions";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export interface RoleDefinitionRecord {
  id: string;
  name: string;
  code: string;
  basePermission: SystemRole;
  parentRoleId: string | null;
  parentRole: {
    id: string;
    code: string;
    name: string;
    basePermission: SystemRole;
  } | null;
  departmentOrTrack: string | null;
  specialization: string | null;
  isSystem: boolean;
  _count: { users: number; childRoles: number };
}

export interface DirectoryUserRecord {
  id: string;
  employeeCode: string;
  email: string | null;
  name: string;
  systemRole: SystemRole;
  roleDefinitionId: string | null;
  roleDefinition: {
    id: string;
    code: string;
    name: string;
    basePermission: SystemRole;
  } | null;
  specialization: string | null;
  designation: string | null;
  isActive: boolean;
  dailyCapacityHours: number;
  workingDays: number[];
  primaryCentreId: string | null;
  primaryCentre: { id: string; code: string; name: string } | null;
  managerId: string | null;
  manager: {
    id: string;
    employeeCode: string;
    name: string;
    systemRole: SystemRole;
    designation: string | null;
  } | null;
  memberships: Array<{
    id: string;
    orgUnitId: string;
    allocationPercent: number;
    isPrimary: boolean;
    roleInTeam: string;
    orgUnit: { id: string; code: string; name: string; type: OrgUnitType };
  }>;
  skills?: Array<{
    id: string;
    skillId: string;
    proficiency: number;
    skill: { id: string; name: string; category: string };
  }>;
}

const ASSIGNABLE_SYSTEM_ROLES: SystemRole[] = [
  "ACADEMIC_HEAD",
  "DIRECTOR",
  "HOD",
  "ACADEMIC_COORDINATOR",
  "FACULTY",
  "FACILITY_MANAGER",
  "SST_MEMBER",
];

const SPECIALIZATION_SUGGESTIONS = [
  "DSA",
  "Python",
  "Java",
  "Computer Fundamentals",
  "Full Stack Development",
  "Data Analytics",
  "Campus Operations",
  "Student Success",
];

const ASSIGNABLE_UNIT_TYPES: OrgUnitType[] = [
  "CENTRE",
  "VERTICAL",
  "SUB_VERTICAL",
  "DEPARTMENT",
  "TEAM",
  "SUB_TEAM",
];

function collectDescendantIds(node: OrgUnitCapacityNode): Set<string> {
  const ids = new Set<string>([node.id]);
  for (const c of node.children) {
    for (const d of collectDescendantIds(c)) ids.add(d);
  }
  return ids;
}

export function AddOrgUnitModal({
  flatUnits,
  potentialLeads,
  defaultParentId,
  onClose,
  onCreated,
}: {
  flatUnits: OrgUnitCapacityNode[];
  potentialLeads: Array<{
    id: string;
    name: string;
    employeeCode: string;
    systemRole: SystemRole;
  }>;
  defaultParentId: string;
  onClose: () => void;
  onCreated: (newUnitId: string, parentId: string) => void;
}) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [type, setType] = useState<OrgUnitType>("SUB_VERTICAL");
  const [parentId, setParentId] = useState(defaultParentId || flatUnits[0]?.id || "");
  const [leadId, setLeadId] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/org-units", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code,
          name,
          type,
          parentId,
          leadId: leadId || null,
          description: description || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to create unit");
        return;
      }
      onCreated(data.orgUnit.id, parentId);
    } catch {
      setError("Network error creating OrgUnit");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Add Vertical or Sub-Vertical"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]"
    >
      <Card className="w-full max-w-md border-slate-200 bg-white shadow-xl">
        <CardHeader className="flex flex-row items-center justify-between pb-3 border-b border-slate-100">
          <div>
            <CardTitle className="text-base font-semibold">
              Add Vertical / Sub-Vertical
            </CardTitle>
            <CardDescription className="text-xs">
              Add a Centre, Vertical, Sub-Vertical, or Team anywhere in PW-IOI
            </CardDescription>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </CardHeader>

        <CardContent className="pt-4">
          <form onSubmit={handleSubmit} className="space-y-3.5">
            {error && (
              <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Unit Code
                </label>
                <input
                  type="text"
                  required
                  aria-label="New Unit Code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="SUBV-BLR-CP"
                  className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm focus:border-[#0F766E] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Unit Type
                </label>
                <select
                  aria-label="New Unit Type"
                  value={type}
                  onChange={(e) => setType(e.target.value as OrgUnitType)}
                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm"
                >
                  {ASSIGNABLE_UNIT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Unit Name
              </label>
              <input
                type="text"
                required
                aria-label="New Unit Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Competitive Programming Cell"
                className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm focus:border-[#0F766E] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Parent OrgUnit
              </label>
              <select
                required
                aria-label="New Unit Parent"
                value={parentId}
                onChange={(e) => setParentId(e.target.value)}
                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm"
              >
                {flatUnits.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.code} · {u.type})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Unit Lead / HOD (Optional)
              </label>
              <select
                aria-label="New Unit Lead"
                value={leadId}
                onChange={(e) => setLeadId(e.target.value)}
                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm"
              >
                <option value="">No lead assigned</option>
                {potentialLeads.map((lead) => (
                  <option key={lead.id} value={lead.id}>
                    {lead.name} ({lead.employeeCode} ·{" "}
                    {SYSTEM_ROLE_LABELS[lead.systemRole]})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Description (Optional)
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Scope & reporting purpose"
                className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={submitting}
                className="bg-[#0F766E] hover:bg-[#115E59] text-white"
              >
                {submitting ? "Creating..." : "Create Unit"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

export function EditOrgUnitModal({
  unit,
  flatUnits,
  potentialLeads,
  onClose,
  onUpdated,
  onDeleted,
}: {
  unit: OrgUnitCapacityNode;
  flatUnits: OrgUnitCapacityNode[];
  potentialLeads: Array<{
    id: string;
    name: string;
    employeeCode: string;
    systemRole: SystemRole;
  }>;
  onClose: () => void;
  onUpdated: (unitId: string, parentId: string | null) => void;
  onDeleted: () => void;
}) {
  const [name, setName] = useState(unit.name);
  const [code, setCode] = useState(unit.code);
  const [type, setType] = useState<OrgUnitType>(unit.type);
  const [parentId, setParentId] = useState<string>(unit.parentId ?? "");
  const [leadId, setLeadId] = useState<string>(unit.leadId ?? "");
  const [description, setDescription] = useState(unit.description ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const disallowedParents = collectDescendantIds(unit);
  const validParents = flatUnits.filter((u) => !disallowedParents.has(u.id));
  const isRootOrg = unit.type === "ORGANIZATION";

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await fetch(`/api/org-units/${unit.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          code,
          type,
          description: description.trim() || null,
          ...(isRootOrg ? {} : { parentId: parentId || null }),
          leadId: leadId || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to update OrgUnit");
        return;
      }
      onUpdated(unit.id, parentId || null);
    } catch {
      setError("Network error updating OrgUnit");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    setError(null);
    setDeleting(true);
    try {
      const res = await fetch(`/api/org-units/${unit.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to delete OrgUnit");
        return;
      }
      onDeleted();
    } catch {
      setError("Network error deleting OrgUnit");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Redesign or Edit OrgUnit"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]"
    >
      <Card className="w-full max-w-md border-slate-200 bg-white shadow-xl">
        <CardHeader className="flex flex-row items-center justify-between pb-3 border-b border-slate-100">
          <div>
            <CardTitle className="text-base font-semibold">
              Redesign / Edit Unit
            </CardTitle>
            <CardDescription className="text-xs">
              Rename, change type, re-parent in hierarchy, or update unit lead
            </CardDescription>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </CardHeader>

        <CardContent className="pt-4">
          <form onSubmit={handleSave} className="space-y-3.5">
            {error && (
              <div
                role="alert"
                className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
              >
                {error}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Unit Code
                </label>
                <input
                  type="text"
                  required
                  aria-label="Edit Unit Code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Unit Type
                </label>
                <select
                  aria-label="Edit Unit Type"
                  value={type}
                  disabled={isRootOrg}
                  onChange={(e) => setType(e.target.value as OrgUnitType)}
                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm disabled:opacity-60"
                >
                  {isRootOrg ? (
                    <option value="ORGANIZATION">ORGANIZATION</option>
                  ) : (
                    ASSIGNABLE_UNIT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Unit Name
              </label>
              <input
                type="text"
                required
                aria-label="Edit Unit Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm"
              />
            </div>

            {!isRootOrg && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Parent Unit (Re-parent / Move)
                </label>
                <select
                  required
                  aria-label="Edit Unit Parent"
                  value={parentId}
                  onChange={(e) => setParentId(e.target.value)}
                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm"
                >
                  {validParents.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.code} · {u.type})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Unit Lead / HOD
              </label>
              <select
                aria-label="Edit Unit Lead"
                value={leadId}
                onChange={(e) => setLeadId(e.target.value)}
                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm"
              >
                <option value="">No lead assigned</option>
                {potentialLeads.map((lead) => (
                  <option key={lead.id} value={lead.id}>
                    {lead.name} ({lead.employeeCode} ·{" "}
                    {SYSTEM_ROLE_LABELS[lead.systemRole]})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Description
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm"
              />
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
              {!isRootOrg ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={deleting || saving}
                  onClick={handleDelete}
                  className="text-rose-700 border-rose-200 hover:bg-rose-50 text-xs gap-1"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {deleting ? "Deleting..." : "Delete Unit"}
                </Button>
              ) : (
                <span />
              )}

              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onClose}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={saving || deleting}
                  className="bg-[#0F766E] hover:bg-[#115E59] text-white"
                >
                  {saving ? "Saving..." : "Save Redesign"}
                </Button>
              </div>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

export function CreateRoleModal({
  roleDefinitions,
  onClose,
  onCreated,
}: {
  roleDefinitions: RoleDefinitionRecord[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [basePermission, setBasePermission] = useState<SystemRole>("FACULTY");
  const [parentRoleId, setParentRoleId] = useState(
    roleDefinitions.find((r) => r.basePermission === "HOD")?.id ??
      roleDefinitions[0]?.id ??
      ""
  );
  const [departmentOrTrack, setDepartmentOrTrack] = useState("B.Tech Academics");
  const [specialization, setSpecialization] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          ...(code.trim() ? { code: code.trim() } : {}),
          basePermission,
          parentRoleId: parentRoleId || null,
          departmentOrTrack: departmentOrTrack.trim() || null,
          specialization: specialization.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to create role");
        return;
      }
      onCreated();
    } catch {
      setError("Network error creating role");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Create New Role"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]"
    >
      <Card className="w-full max-w-md border-slate-200 bg-white shadow-xl">
        <CardHeader className="flex flex-row items-center justify-between pb-3 border-b border-slate-100">
          <div>
            <CardTitle className="text-base font-semibold">
              Create New Role Definition
            </CardTitle>
            <CardDescription className="text-xs">
              Define a PW-IOI role title, permission tier, reporting parent role &amp; track
            </CardDescription>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </CardHeader>

        <CardContent className="pt-4">
          <form onSubmit={handleSubmit} className="space-y-3.5">
            {error && (
              <div
                role="alert"
                className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
              >
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Role Name
                </label>
                <input
                  type="text"
                  required
                  aria-label="New Role Name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Cloud Computing Mentor"
                  className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Code (Optional)
                </label>
                <input
                  type="text"
                  aria-label="New Role Code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="AUTO"
                  className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm font-mono uppercase"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Base Permission Tier
                </label>
                <select
                  aria-label="Base Permission Tier"
                  value={basePermission}
                  onChange={(e) =>
                    setBasePermission(e.target.value as SystemRole)
                  }
                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm"
                >
                  {ASSIGNABLE_SYSTEM_ROLES.map((sr) => (
                    <option key={sr} value={sr}>
                      {SYSTEM_ROLE_LABELS[sr]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Default Parent Role (Reports To)
                </label>
                <select
                  aria-label="Default Parent Role"
                  value={parentRoleId}
                  onChange={(e) => setParentRoleId(e.target.value)}
                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm"
                >
                  <option value="">Top-Level Role</option>
                  {roleDefinitions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({SYSTEM_ROLE_LABELS[r.basePermission]})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Department / Track
                </label>
                <input
                  type="text"
                  aria-label="Role Department or Track"
                  value={departmentOrTrack}
                  onChange={(e) => setDepartmentOrTrack(e.target.value)}
                  placeholder="B.Tech Academics / PW Skills"
                  className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Default Specialization (Optional)
                </label>
                <input
                  type="text"
                  aria-label="Role Specialization"
                  list="pwioi-specializations"
                  value={specialization}
                  onChange={(e) => setSpecialization(e.target.value)}
                  placeholder="DSA / Python / Java / Cloud"
                  className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm"
                />
              </div>
            </div>

            <datalist id="pwioi-specializations">
              {SPECIALIZATION_SUGGESTIONS.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button type="button" variant="outline" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={saving}
                data-testid="submit-create-role-btn"
                className="bg-[#0F766E] hover:bg-[#115E59] text-white"
              >
                {saving ? "Creating..." : "Create Role"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

interface MembershipDraftRow {
  orgUnitId: string;
  allocationPercent: number;
  roleInTeam: string;
  isPrimary: boolean;
}

export function MemberFormModal({
  mode,
  emailOnly = false,
  initialUser,
  defaultOrgUnitId,
  flatUnits,
  centres,
  managers,
  roleDefinitions,
  actorRole,
  onClose,
  onSaved,
}: {
  mode: "create" | "edit";
  emailOnly?: boolean;
  initialUser?: DirectoryUserRecord | null;
  defaultOrgUnitId: string;
  flatUnits: OrgUnitCapacityNode[];
  centres: Array<{ id: string; code: string; name: string }>;
  managers: Array<{
    id: string;
    name: string;
    employeeCode: string;
    systemRole: SystemRole;
    designation: string | null;
  }>;
  roleDefinitions: RoleDefinitionRecord[];
  actorRole: SystemRole;
  onClose: () => void;
  onSaved: (saved?: { name: string; email: string | null }) => void;
}) {
  const [name, setName] = useState(initialUser?.name ?? "");
  const [email, setEmail] = useState(initialUser?.email ?? "");
  const [password, setPassword] = useState("Password123!");
  const [roleDefinitionId, setRoleDefinitionId] = useState<string>(
    initialUser?.roleDefinitionId ??
      roleDefinitions.find((r) => r.basePermission === "FACULTY")?.id ??
      roleDefinitions[0]?.id ??
      ""
  );
  const [systemRole, setSystemRole] = useState<SystemRole>(
    initialUser?.systemRole ?? "FACULTY"
  );
  const [specialization, setSpecialization] = useState(
    initialUser?.specialization ?? ""
  );
  const [designation, setDesignation] = useState(
    initialUser?.designation ?? ""
  );
  const [dailyCapacityHours, setDailyCapacityHours] = useState<number>(
    initialUser?.dailyCapacityHours ?? 8
  );
  const [primaryCentreId, setPrimaryCentreId] = useState<string>(
    initialUser?.primaryCentreId ?? centres[0]?.id ?? ""
  );
  const [managerId, setManagerId] = useState<string>(
    initialUser?.managerId ?? ""
  );
  const [memberships, setMemberships] = useState<MembershipDraftRow[]>(() => {
    if (initialUser && initialUser.memberships.length > 0) {
      return initialUser.memberships.map((m) => ({
        orgUnitId: m.orgUnitId,
        allocationPercent: m.allocationPercent,
        roleInTeam: m.roleInTeam,
        isPrimary: m.isPrimary,
      }));
    }
    return defaultOrgUnitId
      ? [
          {
            orgUnitId: defaultOrgUnitId,
            allocationPercent: 100,
            roleInTeam: "Member",
            isPrimary: true,
          },
        ]
      : [];
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const availableManagers = managers.filter((m) => m.id !== initialUser?.id);

  function handleRoleDefinitionChange(nextRoleDefId: string) {
    setRoleDefinitionId(nextRoleDefId);
    const chosen = roleDefinitions.find((r) => r.id === nextRoleDefId);
    if (chosen) {
      setSystemRole(chosen.basePermission);
      if (!designation.trim()) {
        setDesignation(chosen.name);
      }
      if (!specialization.trim() && chosen.specialization) {
        setSpecialization(chosen.specialization);
      }
    }
  }

  function addAllocationRow() {
    const unusedUnit =
      flatUnits.find((u) => !memberships.some((m) => m.orgUnitId === u.id)) ??
      flatUnits[0];
    if (!unusedUnit) return;
    setMemberships((prev) => [
      ...prev,
      {
        orgUnitId: unusedUnit.id,
        allocationPercent: Math.max(
          10,
          100 - prev.reduce((s, r) => s + r.allocationPercent, 0)
        ),
        roleInTeam: "Member",
        isPrimary: prev.length === 0,
      },
    ]);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const normalizedEmail = email.trim() || null;
      const payload = emailOnly
        ? { email: normalizedEmail }
        : {
            name,
            email: normalizedEmail,
            ...(mode === "create" ? { password } : {}),
            systemRole,
            roleDefinitionId: roleDefinitionId || null,
            specialization: specialization.trim() || null,
            designation: designation.trim() || null,
            dailyCapacityHours: Number(dailyCapacityHours),
            primaryCentreId: primaryCentreId || null,
            managerId: managerId || null,
            memberships,
          };

      const res = await fetch(
        mode === "create" ? "/api/users" : `/api/users/${initialUser!.id}`,
        {
          method: mode === "create" ? "POST" : "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to save member");
        return;
      }
      onSaved({
        name: data.user?.name ?? (name || initialUser?.name || "Member"),
        email: data.user?.email ?? normalizedEmail,
      });
    } catch {
      setError("Network error saving member");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={mode === "create" ? "Add Member" : "Edit Member"}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 overflow-y-auto backdrop-blur-[1px]"
    >
      <Card className="w-full max-w-xl border-slate-200 bg-white shadow-xl my-8 max-h-[92vh] overflow-y-auto">
        <CardHeader className="flex flex-row items-center justify-between pb-3 border-b border-slate-100 sticky top-0 bg-white z-10">
          <div>
            <CardTitle className="text-base font-semibold">
              {mode === "create"
                ? "Add Member"
                : emailOnly
                  ? `Edit Email — ${initialUser?.name}`
                  : `Edit Member — ${initialUser?.name}`}
            </CardTitle>
            <CardDescription className="text-xs">
              {emailOnly
                ? "Update or clear work email for task assignment emails and Google Calendar RSVP invites"
                : "Configure profile, work email, reporting line (HOD / Centre Director), and vertical allocations"}
            </CardDescription>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </CardHeader>

        <CardContent className="pt-4">
          <form onSubmit={handleSubmit} className="space-y-3.5">
            {error && (
              <div
                role="alert"
                className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
              >
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {!emailOnly && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    aria-label="Member Name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Aarav Verma"
                    className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm"
                  />
                </div>
              )}
              <div className={emailOnly ? "sm:col-span-2" : ""}>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-700">
                    Work Email (Optional)
                  </label>
                  {email.trim() !== "" && (
                    <button
                      type="button"
                      data-testid="clear-member-email-btn"
                      onClick={() => setEmail("")}
                      className="text-[11px] font-medium text-rose-600 hover:text-rose-700 hover:underline cursor-pointer"
                    >
                      Clear Email
                    </button>
                  )}
                </div>
                <input
                  type="email"
                  aria-label="Member Email"
                  data-testid="member-email-input"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Leave blank to test 'Email not found'"
                  className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Leave blank to trigger &ldquo;Email not found&rdquo; warning when assigning tasks.
                </p>
              </div>
            </div>

            {!emailOnly && mode === "create" && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Initial Password
                </label>
                <input
                  type="text"
                  required
                  aria-label="Member Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm font-mono"
                />
              </div>
            )}

            {!emailOnly && (
              <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Position / Role Definition
                </label>
                <select
                  aria-label="Member Role Definition"
                  value={roleDefinitionId}
                  onChange={(e) => handleRoleDefinitionChange(e.target.value)}
                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm"
                >
                  <option value="">Custom (Use Permission Tier)</option>
                  {roleDefinitions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({SYSTEM_ROLE_LABELS[r.basePermission]})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  System Permission Tier
                </label>
                <select
                  aria-label="Member Role"
                  value={systemRole}
                  onChange={(e) => setSystemRole(e.target.value as SystemRole)}
                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm"
                >
                  {ASSIGNABLE_SYSTEM_ROLES.filter(
                    (sr) =>
                      actorRole === "ACADEMIC_HEAD" || sr !== "ACADEMIC_HEAD"
                  ).map((sr) => (
                    <option key={sr} value={sr}>
                      {SYSTEM_ROLE_LABELS[sr]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Specialization / Subject
                </label>
                <input
                  type="text"
                  list="member-specializations"
                  aria-label="Member Specialization"
                  value={specialization}
                  onChange={(e) => setSpecialization(e.target.value)}
                  placeholder="DSA / Python / Java"
                  className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm"
                />
                <datalist id="member-specializations">
                  {SPECIALIZATION_SUGGESTIONS.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Designation
                </label>
                <input
                  type="text"
                  aria-label="Member Designation"
                  value={designation}
                  onChange={(e) => setDesignation(e.target.value)}
                  placeholder="Faculty — DSA"
                  className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Daily Hours ({Number(dailyCapacityHours || 0) * 5}h/wk)
                </label>
                <input
                  type="number"
                  min={1}
                  max={16}
                  step={0.5}
                  required
                  aria-label="Member Daily Hours"
                  value={dailyCapacityHours}
                  onChange={(e) =>
                    setDailyCapacityHours(Number(e.target.value))
                  }
                  className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Primary Centre
                </label>
                <select
                  aria-label="Member Primary Centre"
                  value={primaryCentreId}
                  onChange={(e) => setPrimaryCentreId(e.target.value)}
                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm"
                >
                  <option value="">None (Org-level)</option>
                  {centres.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Reports To (HOD / Centre Director)
                </label>
                <select
                  aria-label="Member Reporting Manager"
                  value={managerId}
                  onChange={(e) => setManagerId(e.target.value)}
                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm"
                >
                  <option value="">No manager</option>
                  {availableManagers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.designation ?? SYSTEM_ROLE_LABELS[m.systemRole]})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Vertical / Team Allocations */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800">
                  Team / Vertical Allocations (Total ≤ 100%)
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={addAllocationRow}
                  className="h-7 text-xs gap-1"
                >
                  <Plus className="h-3 w-3" />
                  Add Allocation
                </Button>
              </div>

              {memberships.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No vertical allocations yet. Click Add Allocation to assign
                  this member.
                </p>
              ) : (
                <div className="space-y-2">
                  {memberships.map((m, idx) => (
                    <div
                      key={`${m.orgUnitId}-${idx}`}
                      className="grid grid-cols-12 gap-2 items-center bg-white p-2 rounded border border-slate-200"
                    >
                      <select
                        aria-label={`Allocation Unit ${idx + 1}`}
                        value={m.orgUnitId}
                        onChange={(e) =>
                          setMemberships((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, orgUnitId: e.target.value }
                                : row
                            )
                          )
                        }
                        className="col-span-5 rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                      >
                        {flatUnits.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name} ({u.code})
                          </option>
                        ))}
                      </select>

                      <input
                        type="number"
                        min={1}
                        max={100}
                        aria-label={`Allocation Percent ${idx + 1}`}
                        value={m.allocationPercent}
                        onChange={(e) =>
                          setMemberships((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? {
                                    ...row,
                                    allocationPercent: Number(e.target.value),
                                  }
                                : row
                            )
                          )
                        }
                        className="col-span-2 rounded border border-slate-200 px-2 py-1 text-xs font-mono"
                      />

                      <input
                        type="text"
                        aria-label={`Allocation Role ${idx + 1}`}
                        value={m.roleInTeam}
                        onChange={(e) =>
                          setMemberships((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, roleInTeam: e.target.value }
                                : row
                            )
                          )
                        }
                        placeholder="Role"
                        className="col-span-4 rounded border border-slate-200 px-2 py-1 text-xs"
                      />

                      <button
                        type="button"
                        aria-label={`Remove allocation ${idx + 1}`}
                        onClick={() =>
                          setMemberships((prev) =>
                            prev.filter((_, i) => i !== idx)
                          )
                        }
                        className="col-span-1 text-slate-400 hover:text-rose-600 flex justify-center"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
              </>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button type="button" variant="outline" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={saving}
                data-testid="save-member-btn"
                className="bg-[#0F766E] hover:bg-[#115E59] text-white"
              >
                {saving
                  ? "Saving..."
                  : mode === "create"
                    ? "Add Member"
                    : emailOnly
                      ? "Save Email"
                      : "Save Member"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
