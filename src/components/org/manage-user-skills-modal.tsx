"use client";

import React, { useState } from "react";
import { Plus, Tags, Trash2, X } from "lucide-react";
import type { DirectoryUserRecord } from "@/components/org/org-modals";
import { SYSTEM_ROLE_LABELS } from "@/lib/permissions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export interface SkillCatalogOption {
  id: string;
  name: string;
  category: string;
}

export function ManageUserSkillsModal({
  user,
  allSkills,
  onSkillsCatalogChange,
  onClose,
  onUpdated,
}: {
  user: DirectoryUserRecord;
  allSkills: SkillCatalogOption[];
  onSkillsCatalogChange: (nextCatalog: SkillCatalogOption[]) => void;
  onClose: () => void;
  onUpdated: () => Promise<void> | void;
}) {
  const [userSkills, setUserSkills] = useState(user.skills ?? []);
  const [selectedSkillId, setSelectedSkillId] = useState(
    allSkills[0]?.id ?? ""
  );
  const [existingProficiency, setExistingProficiency] = useState<number>(3);
  const [newSkillName, setNewSkillName] = useState("");
  const [newSkillCategory, setNewSkillCategory] = useState("Custom");
  const [newSkillProficiency, setNewSkillProficiency] = useState<number>(4);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refreshCatalogAfterNewSkill(
    updatedUserSkills: NonNullable<DirectoryUserRecord["skills"]>
  ) {
    const merged = new Map(allSkills.map((s) => [s.id, s]));
    for (const us of updatedUserSkills) {
      if (!merged.has(us.skill.id)) {
        merged.set(us.skill.id, us.skill);
      }
    }
    onSkillsCatalogChange(
      Array.from(merged.values()).sort((a, b) => a.name.localeCompare(b.name))
    );
  }

  async function handleAssignExisting() {
    if (!selectedSkillId) return;
    setBusyKey("assign-existing");
    setError(null);
    try {
      const res = await fetch(`/api/users/${user.id}/skills`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          skillId: selectedSkillId,
          proficiency: existingProficiency,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to update employee skill");
        return;
      }
      setUserSkills(data.skills ?? []);
      await onUpdated();
    } catch {
      setError("Network error adding skill");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCreateAndAssign() {
    const trimmed = newSkillName.trim();
    if (trimmed.length < 2) {
      setError("Enter a skill name (at least 2 characters).");
      return;
    }
    setBusyKey("create-new");
    setError(null);
    try {
      const res = await fetch(`/api/users/${user.id}/skills`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmed,
          category: newSkillCategory.trim() || "Custom",
          proficiency: newSkillProficiency,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to create & assign skill");
        return;
      }
      const nextList = data.skills ?? [];
      setUserSkills(nextList);
      await refreshCatalogAfterNewSkill(nextList);
      if (data.userSkill?.skillId) {
        setSelectedSkillId(data.userSkill.skillId);
      }
      setNewSkillName("");
      await onUpdated();
    } catch {
      setError("Network error creating skill");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleChangeProficiency(skillId: string, proficiency: number) {
    setBusyKey(`patch-${skillId}`);
    setError(null);
    try {
      const res = await fetch(`/api/users/${user.id}/skills`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ skillId, proficiency }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to update proficiency");
        return;
      }
      setUserSkills(data.skills ?? []);
      await onUpdated();
    } catch {
      setError("Network error updating proficiency");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRemoveSkill(skillId: string) {
    setBusyKey(`delete-${skillId}`);
    setError(null);
    try {
      const res = await fetch(
        `/api/users/${user.id}/skills?skillId=${encodeURIComponent(skillId)}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to remove skill");
        return;
      }
      setUserSkills(data.skills ?? []);
      await onUpdated();
    } catch {
      setError("Network error removing skill");
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Manage Skills for ${user.name}`}
      data-testid="manage-skills-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]"
    >
      <Card className="w-full max-w-lg border-slate-200 bg-white shadow-2xl max-h-[90vh] overflow-y-auto">
        <CardHeader className="pb-3 border-b border-slate-100">
          <div className="flex items-start justify-between gap-2">
            <div>
              <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Tags className="h-4 w-4 text-[#0F766E]" />
                Manage Skill Set Tags — {user.name}
              </CardTitle>
              <CardDescription className="text-xs mt-0.5">
                {user.employeeCode} · {SYSTEM_ROLE_LABELS[user.systemRole]} ·
                Skill updates feed directly into Smart Assign candidate scoring.
              </CardDescription>
            </div>
            <button
              type="button"
              aria-label="Close Skills Modal"
              onClick={onClose}
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </CardHeader>

        <CardContent className="pt-4 space-y-4 text-xs">
          {error && (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700">
              {error}
            </div>
          )}

          {/* Current Skill Tags */}
          <div className="space-y-2">
            <div className="font-semibold text-slate-800">
              Assigned Skill Tags ({userSkills.length})
            </div>
            {userSkills.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-200 px-3 py-4 text-center text-slate-400">
                No skill tags assigned yet.
              </div>
            ) : (
              <div className="space-y-1.5">
                {userSkills.map((us) => (
                  <div
                    key={us.skillId}
                    data-testid={`user-skill-row-${us.skill.name}`}
                    className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-slate-900">
                        {us.skill.name}
                      </span>
                      <Badge
                        variant="outline"
                        className="ml-2 text-[10px] text-slate-500 bg-white"
                      >
                        {us.skill.category}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        aria-label={`Proficiency for ${us.skill.name}`}
                        value={us.proficiency}
                        disabled={busyKey !== null}
                        onChange={(e) =>
                          void handleChangeProficiency(
                            us.skillId,
                            Number(e.target.value)
                          )
                        }
                        className="rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                      >
                        {[1, 2, 3, 4, 5].map((lvl) => (
                          <option key={lvl} value={lvl}>
                            Lv {lvl}/5
                          </option>
                        ))}
                      </select>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={busyKey !== null}
                        aria-label={`Remove ${us.skill.name}`}
                        onClick={() => void handleRemoveSkill(us.skillId)}
                        className="h-7 px-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Add Existing Skill */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3 space-y-2">
            <div className="font-semibold text-slate-800">
              Assign Existing Skill Tag
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Existing Skill Select"
                data-testid="existing-skill-select"
                value={selectedSkillId}
                onChange={(e) => setSelectedSkillId(e.target.value)}
                className="flex-1 min-w-[160px] rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
              >
                {allSkills.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.category})
                  </option>
                ))}
              </select>
              <select
                aria-label="Existing Skill Proficiency"
                value={existingProficiency}
                onChange={(e) => setExistingProficiency(Number(e.target.value))}
                className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs"
              >
                {[1, 2, 3, 4, 5].map((lvl) => (
                  <option key={lvl} value={lvl}>
                    Lv {lvl}/5
                  </option>
                ))}
              </select>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busyKey !== null || !selectedSkillId}
                data-testid="assign-existing-skill-btn"
                onClick={() => void handleAssignExisting()}
                className="h-8 text-xs bg-white gap-1"
              >
                <Plus className="h-3.5 w-3.5" />
                Add / Update
              </Button>
            </div>
          </div>

          {/* Create & Assign New Skill Tag */}
          <div className="rounded-lg border border-teal-200 bg-teal-50/40 p-3 space-y-2">
            <div className="font-semibold text-teal-950">
              Create &amp; Assign New Skill Tag
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                aria-label="New Employee Skill Name"
                data-testid="new-user-skill-input"
                value={newSkillName}
                onChange={(e) => setNewSkillName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleCreateAndAssign();
                  }
                }}
                placeholder="Type new skill tag (e.g. Kubernetes)..."
                className="flex-1 min-w-[160px] rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-400 focus:outline-none"
              />
              <input
                type="text"
                aria-label="New Employee Skill Category"
                value={newSkillCategory}
                onChange={(e) => setNewSkillCategory(e.target.value)}
                placeholder="Category"
                className="w-24 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-teal-400 focus:outline-none"
              />
              <select
                aria-label="New Skill Proficiency"
                value={newSkillProficiency}
                onChange={(e) => setNewSkillProficiency(Number(e.target.value))}
                className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs"
              >
                {[1, 2, 3, 4, 5].map((lvl) => (
                  <option key={lvl} value={lvl}>
                    Lv {lvl}/5
                  </option>
                ))}
              </select>
              <Button
                type="button"
                size="sm"
                disabled={busyKey !== null}
                data-testid="create-assign-user-skill-btn"
                onClick={() => void handleCreateAndAssign()}
                className="h-8 bg-[#0F766E] hover:bg-[#115E59] text-white text-xs"
              >
                {busyKey === "create-new" ? "Saving..." : "Create & Assign"}
              </Button>
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="close-skills-modal"
              onClick={onClose}
            >
              Done
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
