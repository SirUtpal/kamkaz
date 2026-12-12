"use client";

import React, { useState } from "react";
import Link from "next/link";
import type {
  SystemRole,
  TaskPriority,
  TaskType,
} from "@prisma/client";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Eraser,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Wand2,
} from "lucide-react";
import { SYSTEM_ROLE_LABELS } from "@/lib/permissions";
import type { ExtractedNLTask } from "@/lib/nl-task-assign";
import type { RankedAssignee } from "@/lib/smart-assign";
import type { AssignableUserOption } from "@/lib/task-assignment";
import { isSameDayDeadline } from "@/lib/task-escalation";
import {
  isCritical24HourAssignment,
  TASK_TYPE_META,
  TASK_TYPE_OPTIONS,
} from "@/lib/task-meta";
import {
  CriticalTaskPopup,
  type CriticalPopupPayload,
} from "@/components/tasks/critical-task-popup";
import {
  buildEmailToastItems,
  EmailNotificationInlineBanner,
  EmailNotificationToastStack,
  type EmailToastItem,
} from "@/components/tasks/email-notification-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

interface OrgUnitOption {
  id: string;
  code: string;
  name: string;
  type: string;
}

interface SkillOption {
  id: string;
  name: string;
  category: string;
}

interface NLSuggestionCandidate extends RankedAssignee {
  skills?: Array<{ skillId: string; skillName: string; proficiency: number }>;
}

interface SmartTaskWorkspaceProps {
  currentUserId: string;
  currentUserRole: SystemRole;
  currentUserManagerName: string | null;
  managerAutoApprovedTypes: TaskType[];
  orgUnits: OrgUnitOption[];
  users: AssignableUserOption[];
  skills: SkillOption[];
}

const EXAMPLE_PROMPTS = [
  "Assign a 6-hour DSA mock test paper review due today to someone strong in DSA and Python at IOI Lucknow",
  "Need a 10-hour Full Stack workshop prep due next Friday with Full Stack Development and React skills at IOI Bengaluru",
  "Schedule an urgent 4-hour today Teaching session on Python for IOI Lucknow",
];

function getTodayLocalIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function SmartTaskWorkspaceClient({
  currentUserId,
  currentUserRole,
  currentUserManagerName,
  managerAutoApprovedTypes,
  orgUnits,
  users,
  skills,
}: SmartTaskWorkspaceProps) {
  const preferredTeam =
    orgUnits.find(
      (u) =>
        u.type === "VERTICAL" ||
        u.type === "SUB_VERTICAL" ||
        u.type === "TEAM" ||
        u.type === "SUB_TEAM"
    ) ?? orgUnits[0];

  // Prompt & extraction state
  const [prompt, setPrompt] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [hasAnalyzed, setHasAnalyzed] = useState(false);
  const [extractionNotes, setExtractionNotes] = useState<string[]>([]);
  const [suggestedNewSkills, setSuggestedNewSkills] = useState<string[]>([]);

  // Structured editable task form state
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [orgUnitId, setOrgUnitId] = useState(preferredTeam?.id ?? "");
  const [taskType, setTaskType] = useState<TaskType>("TEACHING");
  const [priority, setPriority] = useState<TaskPriority>("MEDIUM");
  const [estimatedHours, setEstimatedHours] = useState<number>(8);
  const [startDate, setStartDate] = useState(() => getTodayLocalIsoDate());
  const [dueDate, setDueDate] = useState(() => getTodayLocalIsoDate());

  const [availableSkills, setAvailableSkills] = useState<SkillOption[]>(skills);
  const [selectedSkills, setSelectedSkills] = useState<
    Array<{ skillId: string; skillName: string; minProficiency: number }>
  >([]);
  const [pickerSkillId, setPickerSkillId] = useState(skills[0]?.id ?? "");
  const [pickerMinProf, setPickerMinProf] = useState<number>(3);
  const [newSkillName, setNewSkillName] = useState("");
  const [newSkillCategory, setNewSkillCategory] = useState("Custom");
  const [creatingSkill, setCreatingSkill] = useState(false);
  const [skillCreateError, setSkillCreateError] = useState<string | null>(null);

  // Suggestions & assignee selection state
  const [suggestions, setSuggestions] = useState<NLSuggestionCandidate[]>([]);
  const [rescoring, setRescoring] = useState(false);
  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const [assigneeFilterQuery, setAssigneeFilterQuery] = useState("");
  const [wasRecommended, setWasRecommended] = useState(false);
  const [recommendedUserId, setRecommendedUserId] = useState<string | null>(
    null
  );
  const [overrideReason, setOverrideReason] = useState("");

  // Submission & modal feedback
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdBanner, setCreatedBanner] = useState<{
    id: string;
    code: string;
    title: string;
    priority: TaskPriority;
    approvalStatus: string;
  } | null>(null);
  const [criticalPopupData, setCriticalPopupData] =
    useState<CriticalPopupPayload | null>(null);
  const [emailToasts, setEmailToasts] = useState<EmailToastItem[]>([]);
  const [showEscalationModal, setShowEscalationModal] = useState(false);
  const [criticalJustification, setCriticalJustification] = useState("");
  const [escalationModalError, setEscalationModalError] = useState<
    string | null
  >(null);

  const isSameDaySelected = isSameDayDeadline({
    startDate,
    dueDate,
    referenceDate: getTodayLocalIsoDate(),
  });
  const isCoordSameDayClass =
    currentUserRole === "ACADEMIC_COORDINATOR" &&
    taskType === "TEACHING" &&
    isSameDaySelected;

  const selectedExternalUsers = users.filter(
    (u) => assigneeIds.includes(u.id) && u.requiresManagerApproval
  );
  const selectedIsSelfTaskOnly =
    assigneeIds.length === 1 && assigneeIds[0] === currentUserId;

  const topRec = suggestions[0] ?? null;
  const needsOverrideReason =
    Boolean(recommendedUserId) &&
    assigneeIds.length > 0 &&
    !assigneeIds.includes(recommendedUserId!);

  const filteredAllUsers = users.filter((u) => {
    const q = assigneeFilterQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      u.name.toLowerCase().includes(q) ||
      u.employeeCode.toLowerCase().includes(q) ||
      SYSTEM_ROLE_LABELS[u.systemRole].toLowerCase().includes(q) ||
      (u.primaryCentreName ?? "").toLowerCase().includes(q)
    );
  });

  async function handleAnalyzePrompt(customPrompt?: string) {
    const targetPrompt = (customPrompt ?? prompt).trim();
    if (targetPrompt.length < 3) {
      setAnalyzeError(
        "Describe the task in a few words (hours, skills, centre, or deadline)."
      );
      return;
    }

    setAnalyzing(true);
    setAnalyzeError(null);
    setCreateError(null);
    setCreatedBanner(null);

    try {
      const res = await fetch("/api/tasks/nl-suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: targetPrompt,
          referenceDate: getTodayLocalIsoDate(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAnalyzeError(data.error ?? "Failed to analyze prompt");
        return;
      }

      const extracted: ExtractedNLTask = data.extractedTask;
      setTitle(extracted.title);
      setDescription(extracted.description);
      if (extracted.orgUnitId) setOrgUnitId(extracted.orgUnitId);
      setTaskType(extracted.taskType);
      setPriority(extracted.priority);
      setEstimatedHours(extracted.estimatedHours);
      setStartDate(extracted.startDate);
      setDueDate(extracted.dueDate);
      setSelectedSkills(extracted.requiredSkills ?? []);
      setSuggestedNewSkills(extracted.suggestedNewSkills ?? []);
      setExtractionNotes(extracted.extractionNotes ?? []);

      const nextSuggestions: NLSuggestionCandidate[] = data.suggestions ?? [];
      setSuggestions(nextSuggestions);
      setHasAnalyzed(true);

      if (nextSuggestions.length > 0) {
        setRecommendedUserId(nextSuggestions[0].userId);
        setAssigneeIds([nextSuggestions[0].userId]);
        setWasRecommended(true);
        setOverrideReason("");
      } else {
        setRecommendedUserId(null);
        setAssigneeIds([]);
        setWasRecommended(false);
      }
    } catch {
      setAnalyzeError("Network error analyzing natural-language request");
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleRescoreCandidates() {
    const resolvedOrgUnitId = orgUnitId || preferredTeam?.id || orgUnits[0]?.id;
    if (!resolvedOrgUnitId) return;

    setRescoring(true);
    setAnalyzeError(null);
    try {
      const res = await fetch("/api/tasks/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orgUnitId: resolvedOrgUnitId,
          estimatedHours: Number(estimatedHours) || 8,
          startDate,
          dueDate,
          requiredSkills: selectedSkills.map((s) => ({
            skillId: s.skillId,
            minProficiency: s.minProficiency,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAnalyzeError(data.error ?? "Failed to score candidates");
        return;
      }
      const nextList: NLSuggestionCandidate[] = data.recommendations ?? [];
      setSuggestions(nextList);
      setHasAnalyzed(true);
      if (nextList.length > 0) {
        setRecommendedUserId(nextList[0].userId);
      }
    } catch {
      setAnalyzeError("Network error re-scoring candidates");
    } finally {
      setRescoring(false);
    }
  }

  function handleAddRequiredSkill() {
    if (!pickerSkillId) return;
    const meta = availableSkills.find((s) => s.id === pickerSkillId);
    if (!meta) return;
    setSelectedSkills((prev) => {
      const filtered = prev.filter((s) => s.skillId !== pickerSkillId);
      return [
        ...filtered,
        {
          skillId: pickerSkillId,
          skillName: meta.name,
          minProficiency: pickerMinProf,
        },
      ];
    });
  }

  async function handleCreateAndAddSkill(nameOverride?: string) {
    const trimmed = (nameOverride ?? newSkillName).trim();
    if (trimmed.length < 2) {
      setSkillCreateError("Enter a skill name (at least 2 characters).");
      return;
    }
    setCreatingSkill(true);
    setSkillCreateError(null);
    try {
      const res = await fetch("/api/skills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmed,
          category: newSkillCategory.trim() || "Custom",
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.skill) {
        setSkillCreateError(data.error ?? "Failed to create skill");
        return;
      }
      const created: SkillOption = data.skill;
      setAvailableSkills((prev) =>
        prev.some((s) => s.id === created.id) ? prev : [...prev, created]
      );
      setPickerSkillId(created.id);
      setSelectedSkills((prev) => {
        const filtered = prev.filter((s) => s.skillId !== created.id);
        return [
          ...filtered,
          {
            skillId: created.id,
            skillName: created.name,
            minProficiency: pickerMinProf,
          },
        ];
      });
      setSuggestedNewSkills((prev) =>
        prev.filter((s) => s.toLowerCase() !== created.name.toLowerCase())
      );
      if (!nameOverride) {
        setNewSkillName("");
      }
    } catch {
      setSkillCreateError("Network error creating skill");
    } finally {
      setCreatingSkill(false);
    }
  }

  function toggleAssignee(userId: string) {
    setAssigneeIds((prev) => {
      const exists = prev.includes(userId);
      const next = exists
        ? prev.filter((id) => id !== userId)
        : [...prev, userId];
      if (recommendedUserId) {
        setWasRecommended(next.includes(recommendedUserId));
      }
      return next;
    });
  }

  function handleClear() {
    const today = getTodayLocalIsoDate();
    setPrompt("");
    setTitle("");
    setDescription("");
    setTaskType("TEACHING");
    setPriority("MEDIUM");
    setEstimatedHours(8);
    setStartDate(today);
    setDueDate(today);
    setSelectedSkills([]);
    setSuggestedNewSkills([]);
    setExtractionNotes([]);
    setSuggestions([]);
    setAssigneeIds([]);
    setWasRecommended(false);
    setRecommendedUserId(null);
    setOverrideReason("");
    setAnalyzeError(null);
    setCreateError(null);
    setHasAnalyzed(false);
  }

  async function submitTask(justificationText?: string) {
    const resolvedOrgUnitId = orgUnitId || preferredTeam?.id || orgUnits[0]?.id;
    if (!title.trim() || title.trim().length < 3) {
      setCreateError("Task title must be at least 3 characters.");
      return;
    }
    if (!resolvedOrgUnitId) {
      setCreateError("Select an Org Unit / Team.");
      return;
    }

    setCreating(true);
    setCreateError(null);

    try {
      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || null,
          orgUnitId: resolvedOrgUnitId,
          taskType,
          priority,
          estimatedHours: Number(estimatedHours),
          startDate,
          dueDate,
          assigneeId: assigneeIds[0] ?? null,
          assigneeIds,
          requiredSkills: selectedSkills.map((s) => ({
            skillId: s.skillId,
            minProficiency: s.minProficiency,
          })),
          wasRecommended,
          recommendedUserId,
          overrideReason: overrideReason.trim() || null,
          criticalJustification: justificationText?.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCreateError(data.error ?? "Failed to create task");
        return;
      }

      setShowEscalationModal(false);
      setCriticalJustification("");
      setEscalationModalError(null);

      setCreatedBanner({
        id: data.task.id,
        code: data.task.code,
        title: data.task.title,
        priority: data.task.priority,
        approvalStatus: data.task.approvalStatus,
      });

      const nextToasts = buildEmailToastItems(data.task.code, data);
      if (nextToasts.length > 0) {
        setEmailToasts(nextToasts);
      }

      if (
        data.autoCritical ||
        (Array.isArray(data.notifiedUsers) && data.notifiedUsers.length > 0)
      ) {
        const assignedNames: string[] =
          Array.isArray(data.task?.assignees) && data.task.assignees.length > 0
            ? data.task.assignees.map(
                (a: { user: { name: string } }) => a.user.name
              )
            : data.task?.assignee?.name
              ? [data.task.assignee.name]
              : [];
        setCriticalPopupData({
          taskCode: data.task.code,
          taskTitle: data.task.title,
          taskType: data.task.taskType,
          dueDate: String(data.task.dueDate).slice(0, 10),
          priority: data.task.priority,
          assigneeNames: assignedNames,
          requiresHodApproval: Boolean(data.requiresHodApproval),
          hodApprover: data.hodApprover ?? null,
          notifiedUsers: Array.isArray(data.notifiedUsers)
            ? data.notifiedUsers
            : [],
        });
      }
    } catch {
      setCreateError("Network error creating task");
    } finally {
      setCreating(false);
    }
  }

  async function handleSubmitForm(e: React.FormEvent) {
    e.preventDefault();
    const needsEscalation =
      !isSameDaySelected &&
      isCritical24HourAssignment({
        actorRole: currentUserRole,
        priority,
        startDate,
        dueDate,
        isSelfAssigned: selectedIsSelfTaskOnly,
        hasAssignees: assigneeIds.length > 0,
      });

    if (needsEscalation && !criticalJustification.trim()) {
      setEscalationModalError(null);
      setShowEscalationModal(true);
      return;
    }

    await submitTask(criticalJustification);
  }

  const perAssigneePreviewHours =
    assigneeIds.length > 0
      ? Math.round((Number(estimatedHours || 0) / assigneeIds.length) * 100) /
        100
      : Number(estimatedHours || 0);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <Wand2 className="h-5 w-5 text-[#0F766E]" />
            Smart Task Giving (Natural Language)
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Describe what needs to be done in plain English — KamKaz extracts
            fields, detects same-day critical priority, and ranks best-fit team
            members.
          </p>
        </div>

        <Link
          href="/tasks"
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          Back to Tasks List
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {/* Created Success Banner */}
      {createdBanner && (
        <div
          role="status"
          data-testid="nl-created-banner"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 text-xs text-emerald-950">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>
              Created{" "}
              <span className="font-mono font-bold">{createdBanner.code}</span>{" "}
              — <span className="font-semibold">{createdBanner.title}</span>{" "}
              ({createdBanner.priority} · {createdBanner.approvalStatus}).
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href={`/tasks/${createdBanner.id}`}
              className="rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
            >
              View Task
            </Link>
            <Link
              href="/tasks"
              className="rounded-md border border-emerald-300 bg-white px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100/60"
            >
              Open All Tasks
            </Link>
          </div>
        </div>
      )}

      <EmailNotificationInlineBanner
        items={emailToasts}
        onDismissAll={() => setEmailToasts([])}
      />

      {/* Natural Language Prompt Input */}
      <Card className="border-teal-200 bg-linear-to-br from-teal-50/55 via-white to-white shadow-xs">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
            <Sparkles className="h-4 w-4 text-[#0F766E]" />
            Explain Your Task Request
          </CardTitle>
          <CardDescription className="text-xs">
            Mention hours, deadline (today, tomorrow, next Friday, YYYY-MM-DD),
            skills, and campus/vertical (e.g., IOI Lucknow, IOI Bengaluru, PW
            Skills).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {analyzeError && (
            <div
              role="alert"
              className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
            >
              {analyzeError}
            </div>
          )}

          <textarea
            rows={3}
            aria-label="Natural-language task prompt"
            data-testid="nl-task-prompt"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="e.g. Assign a 6-hour DSA mock test paper review due today to someone strong in DSA and Python at IOI Lucknow"
            className="w-full rounded-lg border border-teal-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none shadow-2xs"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-500 mr-1">
                Examples:
              </span>
              {EXAMPLE_PROMPTS.map((ex, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setPrompt(ex);
                    void handleAnalyzePrompt(ex);
                  }}
                  className="rounded-full border border-teal-200 bg-white px-2.5 py-1 text-[11px] text-[#0F766E] hover:bg-[#F0FDFA] transition-colors cursor-pointer"
                >
                  Example {idx + 1}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleClear}
                className="h-9 text-xs gap-1"
              >
                <Eraser className="h-3.5 w-3.5" />
                Clear
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={analyzing}
                data-testid="nl-analyze-btn"
                onClick={() => void handleAnalyzePrompt()}
                className="h-9 bg-[#0F766E] hover:bg-[#115E59] text-white text-xs gap-1.5"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {analyzing ? "Analyzing..." : "Analyze & Suggest Members"}
              </Button>
            </div>
          </div>

          {hasAnalyzed && extractionNotes.length > 0 && (
            <div
              data-testid="nl-extraction-notes"
              className="flex flex-wrap gap-1.5 pt-1"
            >
              {extractionNotes.map((note, idx) => (
                <Badge
                  key={idx}
                  variant="secondary"
                  className="bg-[#F0FDFA] text-[#115E59] border border-teal-200/80 text-[11px] font-medium"
                >
                  {note}
                </Badge>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Review & Assignment Grid */}
      <form
        onSubmit={handleSubmitForm}
        className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
      >
        {/* Left: Auto-Filled Structured Task Form */}
        <Card className="lg:col-span-7 border-slate-200 shadow-xs">
          <CardHeader className="pb-3 border-b border-slate-100">
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm font-semibold text-slate-900">
                  Extracted &amp; Editable Task Specification
                </CardTitle>
                <CardDescription className="text-xs">
                  Review or tweak any field before assigning
                </CardDescription>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={rescoring}
                onClick={() => void handleRescoreCandidates()}
                className="h-8 text-xs gap-1"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${rescoring ? "animate-spin" : ""}`}
                />
                Re-Score Members
              </Button>
            </div>
          </CardHeader>

          <CardContent className="pt-4 space-y-4">
            {createError && (
              <div
                role="alert"
                className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
              >
                {createError}
              </div>
            )}

            <div>
              <label
                htmlFor="nl-title"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Task Title
              </label>
              <input
                id="nl-title"
                data-testid="nl-field-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Extracted or custom task title..."
                className="w-full rounded-md border border-slate-200 px-3 py-1.5 text-sm focus:border-[#0F766E] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="nl-desc"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Description
              </label>
              <textarea
                id="nl-desc"
                data-testid="nl-field-description"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Full task instructions..."
                className="w-full rounded-md border border-slate-200 px-3 py-1.5 text-sm focus:border-[#0F766E] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="nl-org"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Org Unit / Team
                </label>
                <select
                  id="nl-org"
                  data-testid="nl-field-orgunit"
                  required
                  value={orgUnitId}
                  onChange={(e) => setOrgUnitId(e.target.value)}
                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm"
                >
                  {orgUnits.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.code} · {u.name} ({u.type})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="nl-type"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Task Type <span className="text-rose-600">*</span>
                </label>
                <select
                  id="nl-type"
                  data-testid="nl-field-tasktype"
                  required
                  value={taskType}
                  onChange={(e) => setTaskType(e.target.value as TaskType)}
                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm"
                >
                  {TASK_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="nl-priority"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Priority
                </label>
                <select
                  id="nl-priority"
                  data-testid="nl-field-priority"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as TaskPriority)}
                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm"
                >
                  <option value="LOW">LOW</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="HIGH">HIGH</option>
                  <option value="CRITICAL">CRITICAL</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="nl-hours"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Estimated Hours
                </label>
                <input
                  id="nl-hours"
                  data-testid="nl-field-hours"
                  type="number"
                  min={0.5}
                  max={500}
                  step={0.5}
                  required
                  value={estimatedHours}
                  onChange={(e) => setEstimatedHours(Number(e.target.value))}
                  className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="nl-start"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Start Date
                </label>
                <input
                  id="nl-start"
                  data-testid="nl-field-start"
                  type="date"
                  required
                  suppressHydrationWarning
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    if (e.target.value > dueDate) {
                      setDueDate(e.target.value);
                    }
                  }}
                  className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="nl-due"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Due Date
                </label>
                <input
                  id="nl-due"
                  data-testid="nl-field-due"
                  type="date"
                  required
                  suppressHydrationWarning
                  min={startDate}
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm"
                />
              </div>
            </div>

            {isSameDaySelected && (
              <div
                data-testid="nl-same-day-critical-notice"
                className="rounded-lg border border-rose-200 bg-rose-50/80 px-3 py-2 text-xs text-rose-900 space-y-1"
              >
                <div className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 text-rose-600 shrink-0" />
                  Same-Day Deadline — Auto-Flagged as CRITICAL
                </div>
                <p>
                  Due date is today: priority will be persisted as{" "}
                  <span className="font-semibold">CRITICAL</span> and
                  one-level-higher leadership will be alerted.
                </p>
                {isCoordSameDayClass && (
                  <p className="font-medium text-amber-900">
                    Academic Coordinator Class Rule: This Teaching task also
                    requires HOD approval before activation and alerts the
                    Centre Director.
                  </p>
                )}
              </div>
            )}

            {/* Required Skills Picker & NL Unmatched Skill Chips */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
              <div className="text-xs font-semibold text-slate-800">
                Required Skills
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Select Skill"
                  value={pickerSkillId}
                  onChange={(e) => setPickerSkillId(e.target.value)}
                  className="flex-1 min-w-[160px] rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                >
                  {availableSkills.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.category})
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Min Proficiency"
                  value={pickerMinProf}
                  onChange={(e) => setPickerMinProf(Number(e.target.value))}
                  className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                >
                  {[1, 2, 3, 4, 5].map((lvl) => (
                    <option key={lvl} value={lvl}>
                      Min {lvl}/5
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleAddRequiredSkill}
                  className="h-8 text-xs"
                >
                  Add Skill
                </Button>
              </div>

              {/* Editable Custom Skill Name */}
              <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200/70">
                <input
                  type="text"
                  aria-label="New Skill Name"
                  value={newSkillName}
                  onChange={(e) => setNewSkillName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleCreateAndAddSkill();
                    }
                  }}
                  placeholder="Or type a custom skill name..."
                  className="flex-1 min-w-[160px] rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-400 focus:outline-none"
                />
                <input
                  type="text"
                  aria-label="New Skill Category"
                  value={newSkillCategory}
                  onChange={(e) => setNewSkillCategory(e.target.value)}
                  className="w-24 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-teal-400 focus:outline-none"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={creatingSkill}
                  onClick={() => void handleCreateAndAddSkill()}
                  className="h-8 text-xs bg-white"
                >
                  {creatingSkill ? "Adding..." : "Create & Add"}
                </Button>
              </div>

              {suggestedNewSkills.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[11px] text-[#0F766E] font-medium">
                    Detected extra terms:
                  </span>
                  {suggestedNewSkills.map((term) => (
                    <button
                      key={term}
                      type="button"
                      disabled={creatingSkill}
                      onClick={() => void handleCreateAndAddSkill(term)}
                      className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-white px-2 py-0.5 text-[11px] font-medium text-[#0F766E] hover:bg-[#F0FDFA]"
                    >
                      <Plus className="h-3 w-3" />
                      Create &amp; Add {term}
                    </button>
                  ))}
                </div>
              )}

              {skillCreateError && (
                <div className="text-[11px] text-rose-600">
                  {skillCreateError}
                </div>
              )}

              {selectedSkills.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {selectedSkills.map((s) => (
                    <Badge
                      key={s.skillId}
                      variant="secondary"
                      className="bg-white border border-slate-200 text-xs gap-1.5 pr-1"
                    >
                      {s.skillName} (≥{s.minProficiency}/5)
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedSkills((prev) =>
                            prev.filter((x) => x.skillId !== s.skillId)
                          )
                        }
                        aria-label={`Remove ${s.skillName}`}
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            {selectedIsSelfTaskOnly && (
              <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900 space-y-1">
                <div className="font-semibold flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5" />
                  Self-Task Workflow
                </div>
                {managerAutoApprovedTypes.includes(taskType) ? (
                  <p>
                    Auto-approval is enabled by{" "}
                    <span className="font-semibold">
                      {currentUserManagerName ?? "your manager"}
                    </span>{" "}
                    for {TASK_TYPE_META[taskType].label}.
                  </p>
                ) : (
                  <p>
                    Submitted as{" "}
                    <span className="font-semibold">Pending Approval</span> to{" "}
                    <span className="font-semibold">
                      {currentUserManagerName ?? "your manager"}
                    </span>
                    .
                  </p>
                )}
              </div>
            )}

            {selectedExternalUsers.length > 0 && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 space-y-1">
                <div className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-700" />
                  Reporting Manager Approval Required
                </div>
                {selectedExternalUsers.map((u) => (
                  <p key={u.id}>
                    Will notify <span className="font-semibold">{u.name}</span>
                    &apos;s manager (
                    <span className="font-semibold">
                      {u.managerName ?? "Academic Head"}
                    </span>
                    ) before hours count toward workload.
                  </p>
                ))}
              </div>
            )}

            {needsOverrideReason && topRec && (
              <div>
                <label
                  htmlFor="nl-override"
                  className="block text-xs font-medium text-amber-800 mb-1"
                >
                  Override Reason (Selected assignee differs from top rank{" "}
                  {topRec.name})
                </label>
                <input
                  id="nl-override"
                  type="text"
                  required
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder="Why select another team member instead of top recommendation?"
                  className="w-full rounded-md border border-amber-300 bg-amber-50/40 px-2.5 py-1.5 text-sm focus:border-amber-500 focus:outline-none"
                />
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
              <div className="text-xs text-slate-600">
                Selected Assignees:{" "}
                <span className="font-semibold text-slate-900">
                  {assigneeIds.length}
                </span>
                {assigneeIds.length > 0 && (
                  <span className="ml-1.5 font-mono text-[#0F766E] font-semibold">
                    ({perAssigneePreviewHours}h each)
                  </span>
                )}
              </div>

              <Button
                type="submit"
                size="sm"
                disabled={creating}
                data-testid="nl-submit-task-btn"
                className="bg-[#0F766E] hover:bg-[#115E59] text-white text-xs h-9 gap-1.5"
              >
                <Check className="h-4 w-4" />
                {creating ? "Creating & Assigning..." : "Assign & Create Task"}
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Right: Suggested Assignees + Eligible Directory Picker */}
        <Card className="lg:col-span-5 border-slate-200 shadow-xs">
          <CardHeader className="pb-3 border-b border-slate-100">
            <CardTitle className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-[#0F766E]" />
              Suggested Members ({suggestions.length})
            </CardTitle>
            <CardDescription className="text-xs">
              Ranked by extracted skills (45%), free window capacity (40%), and
              workload risk (15%)
            </CardDescription>
          </CardHeader>

          <CardContent className="pt-4 space-y-4">
            {suggestions.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 p-5 text-center text-xs text-slate-500">
                Enter a natural-language task description above and click{" "}
                <span className="font-semibold text-[#0F766E]">
                  Analyze &amp; Suggest Members
                </span>{" "}
                to rank matching team members.
              </div>
            ) : (
              <div className="space-y-2.5" data-testid="nl-suggestions-list">
                {suggestions.map((cand, idx) => {
                  const isSelected = assigneeIds.includes(cand.userId);
                  return (
                    <div
                      key={cand.userId}
                      data-testid={`nl-candidate-${cand.employeeCode}`}
                      className={`rounded-lg border p-3 text-xs space-y-2 transition-colors ${
                        isSelected
                          ? "border-[#0F766E] bg-[#F0FDFA]"
                          : "border-slate-200 bg-white"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-slate-900">
                              #{idx + 1} {cand.name}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500">
                              {cand.employeeCode}
                            </span>
                            <Badge className="bg-[#0F766E] text-white hover:bg-[#0F766E] text-[10px]">
                              Match {cand.compositeScore}/100
                            </Badge>
                            {cand.requiresManagerApproval && (
                              <Badge
                                variant="outline"
                                className="border-amber-300 bg-amber-50 text-amber-800 text-[10px]"
                              >
                                Mgr Approval Req
                              </Badge>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {cand.designation ?? cand.role} ·{" "}
                            <span
                              className={
                                cand.projectedUtilizationPct > 100
                                  ? "font-semibold text-rose-600"
                                  : "font-medium text-slate-700"
                              }
                            >
                              {cand.freeHoursBefore.toFixed(1)}h free · Proj.{" "}
                              {cand.projectedUtilizationPct.toFixed(0)}%
                            </span>
                          </div>
                        </div>

                        <Button
                          type="button"
                          size="sm"
                          variant={isSelected ? "default" : "outline"}
                          data-testid={`nl-select-${cand.employeeCode}`}
                          onClick={() => toggleAssignee(cand.userId)}
                          className={`h-7 text-xs shrink-0 ${
                            isSelected
                              ? "bg-[#0F766E] hover:bg-[#115E59] text-white"
                              : ""
                          }`}
                        >
                          {isSelected ? "Selected" : "Select"}
                        </Button>
                      </div>

                      {cand.skills && cand.skills.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {cand.skills.map((s) => {
                            const matched = selectedSkills.some(
                              (req) => req.skillId === s.skillId
                            );
                            return (
                              <Badge
                                key={s.skillId}
                                variant="outline"
                                className={`text-[10px] ${
                                  matched
                                    ? "border-emerald-300 bg-emerald-50 text-emerald-800 font-semibold"
                                    : "border-slate-200 bg-slate-50 text-slate-600"
                                }`}
                              >
                                {s.skillName} · {s.proficiency}/5
                              </Badge>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex flex-wrap gap-1">
                        {cand.reasons.map((r, rIdx) => (
                          <span
                            key={rIdx}
                            className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600"
                          >
                            {r}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Manual / Multi-Assignee Eligible Directory */}
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <div className="text-xs font-semibold text-slate-700">
                Or Pick Any Eligible Member ({users.length})
              </div>
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={assigneeFilterQuery}
                  onChange={(e) => setAssigneeFilterQuery(e.target.value)}
                  placeholder="Filter by name, code, or centre..."
                  className="w-full rounded-md border border-slate-200 pl-8 pr-2.5 py-1.5 text-xs focus:border-teal-400 focus:outline-none"
                />
              </div>
              <div className="max-h-52 overflow-y-auto rounded-md border border-slate-200 divide-y divide-slate-100">
                {filteredAllUsers.map((u) => {
                  const checked = assigneeIds.includes(u.id);
                  return (
                    <label
                      key={u.id}
                      className={`flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs cursor-pointer hover:bg-slate-50 ${
                        checked ? "bg-[#F0FDFA]" : ""
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAssignee(u.id)}
                          className="rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
                        />
                        <span className="truncate">
                          <span className="font-medium text-slate-900">
                            {u.name}
                          </span>{" "}
                          <span className="font-mono text-[10px] text-slate-400">
                            {u.employeeCode}
                          </span>
                        </span>
                      </span>
                      {u.requiresManagerApproval && (
                        <Badge
                          variant="outline"
                          className="border-amber-200 bg-amber-50 text-amber-800 text-[9px] shrink-0"
                        >
                          Mgr Appr
                        </Badge>
                      )}
                    </label>
                  );
                })}
              </div>
            </div>
          </CardContent>
        </Card>
      </form>

      {/* Level-2 Non-Same-Day Justification Modal */}
      {showEscalationModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Critical Task Assignment — Justification Required"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
        >
          <Card className="w-full max-w-md border-rose-200 bg-white shadow-2xl">
            <CardHeader className="pb-3 border-b border-rose-100 bg-rose-50/60">
              <CardTitle className="text-sm font-bold text-rose-900 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-rose-600" />
                Critical Task Assignment — Justification Required
              </CardTitle>
              <CardDescription className="text-xs text-rose-800">
                Assigning a <span className="font-semibold">{priority}</span>{" "}
                task due within 24 hours triggers a Level-2 Escalation.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-4 space-y-3">
              {escalationModalError && (
                <div className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {escalationModalError}
                </div>
              )}
              <textarea
                rows={3}
                value={criticalJustification}
                onChange={(e) => setCriticalJustification(e.target.value)}
                placeholder="Reason / Justification..."
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-xs focus:border-rose-500 focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowEscalationModal(false)}
                >
                  Go Back
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={creating}
                  onClick={() => {
                    if (!criticalJustification.trim()) {
                      setEscalationModalError("Justification is required.");
                      return;
                    }
                    setEscalationModalError(null);
                    void submitTask(criticalJustification);
                  }}
                  className="bg-rose-600 hover:bg-rose-700 text-white text-xs"
                >
                  Confirm &amp; Escalate
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      <CriticalTaskPopup
        data={criticalPopupData}
        onClose={() => setCriticalPopupData(null)}
      />
      <EmailNotificationToastStack
        items={emailToasts}
        onDismiss={(id) =>
          setEmailToasts((prev) => prev.filter((item) => item.id !== id))
        }
      />
    </div>
  );
}
