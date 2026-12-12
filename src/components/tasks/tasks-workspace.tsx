"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type {
  SystemRole,
  TaskApprovalStatus,
  TaskPriority,
  TaskStatus,
  TaskType,
} from "@prisma/client";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Columns3,
  ListChecks,
  Plus,
  Search,
  Settings2,
  Sparkles,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import {
  isContributorOnlyRole,
  isManagerialRole,
  SYSTEM_ROLE_LABELS,
} from "@/lib/permissions";
import type { RankedAssignee } from "@/lib/smart-assign";
import {
  isCritical24HourAssignment,
  TASK_APPROVAL_BADGE,
  TASK_TYPE_META,
  TASK_TYPE_OPTIONS,
} from "@/lib/task-meta";
import { isSameDayDeadline } from "@/lib/task-escalation";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export interface SerializedTask {
  id: string;
  code: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  taskType: TaskType;
  approvalStatus: TaskApprovalStatus;
  requiresManagerApproval?: boolean;
  criticalJustification?: string | null;
  estimatedHours: number;
  startDate: string;
  dueDate: string;
  completedAt: string | null;
  wasRecommended: boolean;
  orgUnit: {
    id: string;
    code: string;
    name: string;
    type: string;
  };
  assignee: {
    id: string;
    employeeCode: string;
    name: string;
    systemRole: SystemRole;
    designation: string | null;
    managerId?: string | null;
  } | null;
  assignees?: Array<{
    userId: string;
    allocatedHours: number;
    user: {
      id: string;
      employeeCode: string;
      name: string;
      systemRole: SystemRole;
      designation: string | null;
      managerId?: string | null;
    };
  }>;
  creator?: {
    id: string;
    employeeCode: string;
    name: string;
  };
  approvedBy?: {
    id: string;
    employeeCode: string;
    name: string;
  } | null;
  pendingApprover?: {
    id: string;
    employeeCode: string;
    name: string;
  } | null;
  requiredSkills: Array<{
    id: string;
    minProficiency: number;
    skill: {
      id: string;
      name: string;
      category: string;
    };
  }>;
  _count: {
    timesheets: number;
    auditLogs: number;
  };
}

export interface TaskSummaryCounts {
  total: number;
  assigned: number;
  active: number;
  overdue: number;
  completed: number;
  pendingApproval?: number;
}

export interface OrgUnitOption {
  id: string;
  code: string;
  name: string;
  type: string;
}

export interface UserOption {
  id: string;
  employeeCode: string;
  name: string;
  systemRole: SystemRole;
  designation?: string | null;
  primaryCentreName?: string | null;
  managerId?: string | null;
  managerName?: string | null;
  relationship?: string;
  requiresManagerApproval?: boolean;
}

export interface SkillOption {
  id: string;
  name: string;
  category: string;
}

interface TasksWorkspaceProps {
  currentUserId: string;
  currentUserRole: SystemRole;
  currentUserManagerName?: string | null;
  managerAutoApprovedTypes?: TaskType[];
  initialAutoApprovalRules?: Array<{ taskType: TaskType; autoApprove: boolean }>;
  todayIso: string;
  defaultStartDate: string;
  defaultDueDate: string;
  openCreateInitially?: boolean;
  initialTab?: "tasks" | "approvals";
  initialTasks: SerializedTask[];
  initialSummary: TaskSummaryCounts;
  orgUnits: OrgUnitOption[];
  users: UserOption[];
  skills: SkillOption[];
}

const STATUS_BADGE: Record<TaskStatus, string> = {
  TODO: "bg-slate-100 text-slate-700 border-slate-200",
  IN_PROGRESS: "bg-sky-50 text-sky-700 border-sky-200",
  IN_REVIEW: "bg-[#F0FDFA] text-[#0F766E] border-teal-200",
  BLOCKED: "bg-rose-50 text-rose-700 border-rose-200",
  COMPLETED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  CANCELLED: "bg-slate-100 text-slate-400 border-slate-200",
};

const PRIORITY_BADGE: Record<TaskPriority, string> = {
  LOW: "bg-slate-100 text-slate-600 border-slate-200",
  MEDIUM: "bg-amber-50 text-amber-700 border-amber-200",
  HIGH: "bg-orange-50 text-orange-700 border-orange-200",
  CRITICAL: "bg-rose-100 text-rose-800 border-rose-200",
};

const BOARD_STATUSES: TaskStatus[] = [
  "TODO",
  "IN_PROGRESS",
  "IN_REVIEW",
  "BLOCKED",
  "COMPLETED",
];

function isOverdueTask(task: SerializedTask, todayIso: string): boolean {
  return (
    task.dueDate < todayIso &&
    task.status !== "COMPLETED" &&
    task.status !== "CANCELLED"
  );
}

function getTodayLocalIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function TasksWorkspaceClient({
  currentUserId,
  currentUserRole,
  currentUserManagerName = null,
  managerAutoApprovedTypes = [],
  initialAutoApprovalRules = [],
  todayIso,
  openCreateInitially = false,
  initialTab = "tasks",
  initialTasks,
  initialSummary,
  orgUnits,
  users,
  skills,
}: TasksWorkspaceProps) {
  const router = useRouter();
  const [tasks, setTasks] = useState<SerializedTask[]>(initialTasks);
  const [summary, setSummary] = useState<TaskSummaryCounts>(initialSummary);
  const [activeTab, setActiveTab] = useState<"tasks" | "approvals">(initialTab);
  const [viewMode, setViewMode] = useState<"table" | "board">("table");

  // Filters
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [priorityFilter, setPriorityFilter] = useState<string>("ALL");
  const [taskTypeFilter, setTaskTypeFilter] = useState<string>("ALL");
  const [orgUnitFilter, setOrgUnitFilter] = useState<string>("ALL");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [loadingList, setLoadingList] = useState(false);

  const isManagerOrLead = isManagerialRole(currentUserRole);
  const isEmployee = isContributorOnlyRole(currentUserRole);
  const canCreate = true;

  // Auto-Approval Rules drawer state
  const [showRulesDrawer, setShowRulesDrawer] = useState(false);
  const [autoRules, setAutoRules] = useState(initialAutoApprovalRules);
  const [savingRuleType, setSavingRuleType] = useState<TaskType | null>(null);
  const [rulesMessage, setRulesMessage] = useState<string | null>(null);

  // Task Approval queue state
  const [approvalBusyId, setApprovalBusyId] = useState<string | null>(null);
  const [approvalNotes, setApprovalNotes] = useState<Record<string, string>>({});
  const [approvalFeedback, setApprovalFeedback] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);

  // Create Task Modal state
  const preferredTeam =
    orgUnits.find(
      (u) =>
        u.type === "VERTICAL" ||
        u.type === "SUB_VERTICAL" ||
        u.type === "TEAM" ||
        u.type === "SUB_TEAM"
    ) ?? orgUnits[0];
  const [showCreateModal, setShowCreateModal] = useState(
    Boolean(openCreateInitially)
  );
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [orgUnitId, setOrgUnitId] = useState(preferredTeam?.id ?? "");
  const [taskType, setTaskType] = useState<TaskType>("TEACHING");
  const [priority, setPriority] = useState<TaskPriority>("HIGH");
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

  // Smart Suggest & Multi-Assignee state
  const [recommendations, setRecommendations] = useState<RankedAssignee[]>([]);
  const [hasEvaluatedRecommend, setHasEvaluatedRecommend] = useState(false);
  const [loadingRecommend, setLoadingRecommend] = useState(false);
  const [recommendError, setRecommendError] = useState<string | null>(null);
  const [assigneeIds, setAssigneeIds] = useState<string[]>(
    isEmployee ? [currentUserId] : []
  );
  const [assigneeFilterQuery, setAssigneeFilterQuery] = useState("");
  const [wasRecommended, setWasRecommended] = useState(false);
  const [recommendedUserId, setRecommendedUserId] = useState<string | null>(
    null
  );
  const [overrideReason, setOverrideReason] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Level-2 Critical 24h Escalation Confirmation Modal
  const [showEscalationModal, setShowEscalationModal] = useState(false);
  const [criticalJustification, setCriticalJustification] = useState("");
  const [escalationModalError, setEscalationModalError] = useState<
    string | null
  >(null);
  const [criticalPopupData, setCriticalPopupData] =
    useState<CriticalPopupPayload | null>(null);
  const [emailToasts, setEmailToasts] = useState<EmailToastItem[]>([]);

  const fetchFilteredTasks = useCallback(async () => {
    setLoadingList(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (priorityFilter !== "ALL") params.set("priority", priorityFilter);
      if (taskTypeFilter !== "ALL") params.set("taskType", taskTypeFilter);
      if (orgUnitFilter !== "ALL") params.set("orgUnitId", orgUnitFilter);
      if (overdueOnly) params.set("overdueOnly", "true");
      if (search.trim()) params.set("search", search.trim());

      const res = await fetch(`/api/tasks?${params.toString()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        setTasks(
          data.tasks.map((t: SerializedTask) => ({
            ...t,
            startDate: String(t.startDate).slice(0, 10),
            dueDate: String(t.dueDate).slice(0, 10),
            completedAt: t.completedAt ? String(t.completedAt) : null,
          }))
        );
        setSummary(data.summary);
      }
    } finally {
      setLoadingList(false);
    }
  }, [
    statusFilter,
    priorityFilter,
    taskTypeFilter,
    orgUnitFilter,
    overdueOnly,
    search,
  ]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchFilteredTasks();
    }, 150);
    return () => clearTimeout(timer);
  }, [fetchFilteredTasks]);

  function openCreateModal() {
    const today = getTodayLocalIsoDate();
    setActiveTab("tasks");
    setStartDate(today);
    setDueDate(today);
    setCreateError(null);
    setSkillCreateError(null);
    setEscalationModalError(null);
    setShowCreateModal(true);

    // Sync latest skills created via /org without disturbing user inputs
    fetch("/api/skills", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.skills)) {
          setAvailableSkills(data.skills);
        }
      })
      .catch(() => {});
  }

  function closeCreateModal() {
    setShowCreateModal(false);
    if (
      typeof window !== "undefined" &&
      window.location.search.includes("create=1")
    ) {
      router.replace("/tasks", { scroll: false });
    }
  }

  useEffect(() => {
    const handleOpenEvent = () => {
      const today = getTodayLocalIsoDate();
      setActiveTab("tasks");
      setStartDate(today);
      setDueDate(today);
      setCreateError(null);
      setSkillCreateError(null);
      setEscalationModalError(null);
      setShowCreateModal(true);
      fetch("/api/skills", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && Array.isArray(data.skills)) {
            setAvailableSkills(data.skills);
          }
        })
        .catch(() => {});
    };
    window.addEventListener("kamkaz:open-task-modal", handleOpenEvent);
    return () => {
      window.removeEventListener(
        "kamkaz:open-task-modal",
        handleOpenEvent
      );
    };
  }, []);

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

  async function handleCreateAndAddSkill() {
    const trimmed = newSkillName.trim();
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
        setSkillCreateError(data.error ?? "Failed to add skill");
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
      setNewSkillName("");
    } catch {
      setSkillCreateError("Network error while creating skill");
    } finally {
      setCreatingSkill(false);
    }
  }

  async function handleSmartSuggest() {
    const resolvedOrgUnitId = orgUnitId || preferredTeam?.id || orgUnits[0]?.id;
    if (!resolvedOrgUnitId) {
      setRecommendError("Select an Org Unit / Team before running Smart Suggest.");
      return;
    }
    if (!orgUnitId) {
      setOrgUnitId(resolvedOrgUnitId);
    }
    const validHours =
      Number.isFinite(Number(estimatedHours)) && Number(estimatedHours) > 0
        ? Number(estimatedHours)
        : 8;
    if (validHours !== estimatedHours) {
      setEstimatedHours(validHours);
    }

    setLoadingRecommend(true);
    setRecommendError(null);
    setHasEvaluatedRecommend(false);
    try {
      const res = await fetch("/api/tasks/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orgUnitId: resolvedOrgUnitId,
          estimatedHours: validHours,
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
        setRecommendError(data.error ?? "Failed to compute recommendations");
        return;
      }
      setRecommendations(data.recommendations ?? []);
      setRecommendedUserId(data.recommendations?.[0]?.userId ?? null);
      setHasEvaluatedRecommend(true);
    } catch {
      setRecommendError("Network error fetching recommendations");
    } finally {
      setLoadingRecommend(false);
    }
  }

  function toggleAssignee(userId: string, fromSmartSuggest = false) {
    setAssigneeIds((prev) => {
      const exists = prev.includes(userId);
      const next = exists ? prev.filter((id) => id !== userId) : [...prev, userId];
      if (fromSmartSuggest && !exists) {
        setWasRecommended(true);
      } else if (recommendedUserId) {
        setWasRecommended(next.includes(recommendedUserId));
      } else {
        setWasRecommended(false);
      }
      return next;
    });
  }

  function handleSelectRecommended(candidate: RankedAssignee) {
    if (!recommendedUserId && recommendations[0]) {
      setRecommendedUserId(recommendations[0].userId);
    }
    toggleAssignee(candidate.userId, true);
  }

  async function submitTaskCreation(justificationText?: string) {
    setCreateError(null);
    setCreating(true);
    const effectiveAssignees = assigneeIds;
    const resolvedOrgUnitId = orgUnitId || preferredTeam?.id || orgUnits[0]?.id;
    try {
      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          description: description.trim() || null,
          orgUnitId: resolvedOrgUnitId,
          taskType,
          priority,
          estimatedHours: Number(estimatedHours),
          startDate,
          dueDate,
          assigneeId: effectiveAssignees[0] ?? null,
          assigneeIds: effectiveAssignees,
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
      const resetDate = getTodayLocalIsoDate();
      setShowCreateModal(false);
      setTitle("");
      setDescription("");
      setStartDate(resetDate);
      setDueDate(resetDate);
      setSelectedSkills([]);
      setNewSkillName("");
      setSkillCreateError(null);
      setRecommendations([]);
      setHasEvaluatedRecommend(false);
      setAssigneeIds(isEmployee ? [currentUserId] : []);
      setAssigneeFilterQuery("");
      setWasRecommended(false);
      setRecommendedUserId(null);
      setOverrideReason("");
      const nextToasts = buildEmailToastItems(data.task.code, data);
      if (nextToasts.length > 0) {
        setEmailToasts(nextToasts);
      }
      if (
        data.autoCritical ||
        (Array.isArray(data.notifiedUsers) && data.notifiedUsers.length > 0)
      ) {
        const createdAssignees: string[] =
          Array.isArray(data.task?.assignees) && data.task.assignees.length > 0
            ? data.task.assignees.map((a: { user: { name: string } }) => a.user.name)
            : data.task?.assignee?.name
              ? [data.task.assignee.name]
              : [];
        setCriticalPopupData({
          taskCode: data.task.code,
          taskTitle: data.task.title,
          taskType: data.task.taskType,
          dueDate: String(data.task.dueDate).slice(0, 10),
          priority: data.task.priority,
          assigneeNames: createdAssignees,
          requiresHodApproval: Boolean(data.requiresHodApproval),
          hodApprover: data.hodApprover ?? null,
          notifiedUsers: Array.isArray(data.notifiedUsers)
            ? data.notifiedUsers
            : [],
        });
      }
      await fetchFilteredTasks();
    } catch {
      setCreateError("Network error creating task");
    } finally {
      setCreating(false);
    }
  }

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    const effectiveAssignees = assigneeIds;
    const isSelfAssigned =
      effectiveAssignees.length === 1 &&
      effectiveAssignees[0] === currentUserId;
    const sameDaySelected = isSameDayDeadline({
      startDate,
      dueDate,
      referenceDate: getTodayLocalIsoDate(),
    });
    const needsEscalation =
      !sameDaySelected &&
      isCritical24HourAssignment({
        actorRole: currentUserRole,
        priority,
        startDate,
        dueDate,
        isSelfAssigned,
        hasAssignees: effectiveAssignees.length > 0,
      });

    if (needsEscalation && !criticalJustification.trim()) {
      setEscalationModalError(null);
      setShowEscalationModal(true);
      return;
    }

    await submitTaskCreation(criticalJustification);
  }

  async function handleTaskApprovalDecision(
    taskId: string,
    decision: "APPROVE" | "REJECT"
  ) {
    setApprovalBusyId(taskId);
    setApprovalFeedback(null);
    try {
      const res = await fetch(`/api/tasks/${taskId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          approvalAction: decision,
          note: approvalNotes[taskId]?.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setApprovalFeedback({
          kind: "error",
          message: data.error ?? "Failed to process approval",
        });
        return;
      }
      setApprovalFeedback({
        kind: "success",
        message:
          decision === "APPROVE"
            ? `Task ${data.task.code} approved and added to official utilization.`
            : `Task ${data.task.code} rejected.`,
      });
      await fetchFilteredTasks();
    } catch {
      setApprovalFeedback({
        kind: "error",
        message: "Network error processing task approval",
      });
    } finally {
      setApprovalBusyId(null);
    }
  }

  async function handleToggleAutoRule(
    targetType: TaskType,
    nextValue: boolean
  ) {
    setSavingRuleType(targetType);
    setRulesMessage(null);
    try {
      const res = await fetch("/api/tasks/auto-approval-rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          taskType: targetType,
          autoApprove: nextValue,
        }),
      });
      if (res.ok) {
        setAutoRules((prev) => {
          const exists = prev.some((r) => r.taskType === targetType);
          if (exists) {
            return prev.map((r) =>
              r.taskType === targetType ? { ...r, autoApprove: nextValue } : r
            );
          }
          return [...prev, { taskType: targetType, autoApprove: nextValue }];
        });
        const label = TASK_TYPE_META[targetType]?.label ?? targetType;
        setRulesMessage(
          `${label} auto-approval ${nextValue ? "enabled" : "disabled"}.`
        );
      }
    } finally {
      setSavingRuleType(null);
    }
  }

  const needsOverrideReason =
    Boolean(recommendedUserId) &&
    assigneeIds.length > 0 &&
    !assigneeIds.includes(recommendedUserId!);

  const perAssigneePreviewHours =
    assigneeIds.length > 0
      ? Math.round((Number(estimatedHours || 0) / assigneeIds.length) * 100) /
        100
      : Number(estimatedHours || 0);

  const filteredModalUsers = users.filter((u) => {
    const q = assigneeFilterQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      u.name.toLowerCase().includes(q) ||
      u.employeeCode.toLowerCase().includes(q) ||
      (u.managerName?.toLowerCase().includes(q) ?? false)
    );
  });

  const pendingApprovalTasks = tasks.filter((t) => {
    if (t.approvalStatus !== "PENDING_APPROVAL") return false;
    if (currentUserRole === "ACADEMIC_HEAD") return true;
    if (t.creator?.id === currentUserId) return false;
    if (t.requiresManagerApproval) {
      return (
        t.pendingApprover?.id === currentUserId ||
        t.assignee?.managerId === currentUserId ||
        (t.assignees?.some((a) => a.user.managerId === currentUserId) ?? false)
      );
    }
    return isManagerOrLead;
  });

  const selectedExternalUsers = users.filter(
    (u) => assigneeIds.includes(u.id) && u.requiresManagerApproval
  );
  const selectedIsSelfTaskOnly =
    assigneeIds.length === 1 && assigneeIds[0] === currentUserId;
  const isSameDaySelected = isSameDayDeadline({
    startDate,
    dueDate,
    referenceDate: getTodayLocalIsoDate(),
  });
  const isCoordSameDayClass =
    currentUserRole === "ACADEMIC_COORDINATOR" &&
    taskType === "TEACHING" &&
    isSameDaySelected;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Tasks &amp; Smart Assignment
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Scoped delivery backlog, task types, self-task approvals, and
            explainable assignee scoring
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isManagerOrLead && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowRulesDrawer(true)}
              data-testid="open-auto-approval-rules"
              className="h-9 text-xs gap-1.5"
            >
              <Settings2 className="h-3.5 w-3.5" />
              Auto-Approval Rules
            </Button>
          )}
          {canCreate && (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={openCreateModal}
                data-testid="open-smart-task"
                className="border-teal-200 text-[#0F766E] hover:bg-[#F0FDFA] text-xs h-9 gap-1.5"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Smart Task
              </Button>
              <Button
                type="button"
                onClick={openCreateModal}
                data-testid="open-create-task"
                className="bg-[#0F766E] hover:bg-[#115E59] text-white text-xs h-9 gap-1.5"
              >
                <Plus className="h-4 w-4" />
                Create Task
              </Button>
            </>
          )}
        </div>
      </div>

      <EmailNotificationInlineBanner
        items={emailToasts}
        onDismissAll={() => setEmailToasts([])}
      />

      {/* Mode Tabs for Managers / Leads / Approvers */}
      {(isManagerOrLead || pendingApprovalTasks.length > 0) && (
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-2xs">
          <button
            type="button"
            onClick={() => setActiveTab("tasks")}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              activeTab === "tasks"
                ? "bg-[#0F766E] text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            All Tasks ({summary.total})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("approvals")}
            data-testid="tab-task-approvals"
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              activeTab === "approvals"
                ? "bg-[#0F766E] text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Task Approvals
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                activeTab === "approvals"
                  ? "bg-white/20 text-white"
                  : pendingApprovalTasks.length > 0
                    ? "bg-amber-100 text-amber-800"
                    : "bg-slate-100 text-slate-600"
              }`}
            >
              {pendingApprovalTasks.length}
            </span>
          </button>
        </div>
      )}

      {/* Top Summary Strip */}
      <section
        aria-label="Task Summary Counts"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Card className="border-slate-200 shadow-xs">
          <CardHeader className="pb-1 flex flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-slate-500">
              Assigned
            </CardTitle>
            <ListChecks className="h-4 w-4 text-[#0F766E]" />
          </CardHeader>
          <CardContent>
            <div
              data-testid="summary-assigned"
              className="text-2xl font-bold text-slate-900 tabular-nums"
            >
              {summary.assigned}
            </div>
            <p className="text-[11px] text-slate-500 tabular-nums">
              of {summary.total} scoped tasks
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-xs hover:border-slate-300 transition-colors">
          <CardHeader className="pb-1 flex flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-slate-500">
              Active
            </CardTitle>
            <Sparkles className="h-4 w-4 text-sky-600" />
          </CardHeader>
          <CardContent>
            <div
              data-testid="summary-active"
              className="text-2xl font-bold text-slate-900 tabular-nums"
            >
              {summary.active}
            </div>
            <p className="text-[11px] text-slate-500">
              TODO + In Progress + Review
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-xs hover:border-slate-300 transition-colors">
          <CardHeader className="pb-1 flex flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-slate-500">
              Overdue
            </CardTitle>
            <AlertCircle className="h-4 w-4 text-rose-600" />
          </CardHeader>
          <CardContent>
            <div
              data-testid="summary-overdue"
              className="text-2xl font-bold text-rose-600 tabular-nums"
            >
              {summary.overdue}
            </div>
            <p className="text-[11px] text-slate-500">Past due date</p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-xs hover:border-slate-300 transition-colors">
          <CardHeader className="pb-1 flex flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-slate-500">
              Completed
            </CardTitle>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </CardHeader>
          <CardContent>
            <div
              data-testid="summary-completed"
              className="text-2xl font-bold text-emerald-700 tabular-nums"
            >
              {summary.completed}
            </div>
            <p className="text-[11px] text-slate-500">Delivered tasks</p>
          </CardContent>
        </Card>
      </section>

      {/* Filter & View Switcher Bar */}
      <Card className="border-slate-200 shadow-xs">
        <CardContent className="pt-4">
          <div className="flex flex-wrap items-center gap-3 justify-between">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative min-w-[200px] flex-1 max-w-xs">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search code or title..."
                  className="w-full rounded-md border border-slate-200 pl-8 pr-3 py-1.5 text-xs focus:border-[#0F766E] focus:outline-none"
                />
              </div>

              <select
                aria-label="Filter by Status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
              >
                <option value="ALL">All Statuses</option>
                <option value="TODO">TODO</option>
                <option value="IN_PROGRESS">IN_PROGRESS</option>
                <option value="IN_REVIEW">IN_REVIEW</option>
                <option value="BLOCKED">BLOCKED</option>
                <option value="COMPLETED">COMPLETED</option>
                <option value="CANCELLED">CANCELLED</option>
              </select>

              <select
                aria-label="Filter by Priority"
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
              >
                <option value="ALL">All Priorities</option>
                <option value="CRITICAL">CRITICAL</option>
                <option value="HIGH">HIGH</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="LOW">LOW</option>
              </select>

              <select
                aria-label="Filter by Task Type"
                value={taskTypeFilter}
                onChange={(e) => setTaskTypeFilter(e.target.value)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
              >
                <option value="ALL">All Task Types</option>
                {TASK_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by OrgUnit"
                value={orgUnitFilter}
                onChange={(e) => setOrgUnitFilter(e.target.value)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 max-w-[190px]"
              >
                <option value="ALL">All OrgUnits</option>
                {orgUnits.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.code} · {u.name} ({u.type})
                  </option>
                ))}
              </select>

              <Button
                type="button"
                variant={overdueOnly ? "destructive" : "outline"}
                size="sm"
                onClick={() => setOverdueOnly((v) => !v)}
                className="h-8 text-xs"
              >
                Overdue Only
              </Button>
            </div>

            <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode("table")}
                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium ${
                  viewMode === "table"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600"
                }`}
              >
                <Table2 className="h-3.5 w-3.5" />
                Table
              </button>
              <button
                type="button"
                onClick={() => setViewMode("board")}
                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium ${
                  viewMode === "board"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600"
                }`}
              >
                <Columns3 className="h-3.5 w-3.5" />
                Board
              </button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Task Approvals Queue OR Main Task List */}
      {(isManagerOrLead || pendingApprovalTasks.length > 0) &&
      activeTab === "approvals" ? (
        <Card className="border-slate-200 shadow-xs">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold text-slate-900">
              Pending Task Approvals ({pendingApprovalTasks.length})
            </CardTitle>
            <CardDescription className="text-xs">
              Approve self-tasks or peer/non-manager task assignments to your
              direct reports before counting hours toward official utilization
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {approvalFeedback && (
              <div
                role="status"
                className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                  approvalFeedback.kind === "success"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-rose-200 bg-rose-50 text-rose-700"
                }`}
              >
                {approvalFeedback.message}
              </div>
            )}

            {pendingApprovalTasks.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500">
                No tasks are awaiting your approval.
              </div>
            ) : (
              <div className="space-y-3">
                {pendingApprovalTasks.map((t) => {
                  const typeMeta =
                    TASK_TYPE_META[t.taskType] ?? TASK_TYPE_META.OTHERS;
                  const busy = approvalBusyId === t.id;
                  const assigneeNames =
                    t.assignees && t.assignees.length > 0
                      ? t.assignees.map((a) => a.user.name).join(", ")
                      : t.assignee?.name ?? "Unassigned";
                  return (
                    <div
                      key={t.id}
                      data-testid={`approval-row-${t.code}`}
                      className="rounded-lg border border-amber-200 bg-amber-50/30 p-3.5 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link
                              href={`/tasks/${t.id}`}
                              className="font-mono text-xs font-bold text-[#0F766E] hover:underline"
                            >
                              {t.code}
                            </Link>
                            <Badge
                              variant="outline"
                              className={`text-[10px] font-medium ${typeMeta.badgeClass}`}
                            >
                              {typeMeta.label}
                            </Badge>
                            <Badge
                              variant="outline"
                              className={`text-[10px] font-semibold ${PRIORITY_BADGE[t.priority]}`}
                            >
                              {t.priority}
                            </Badge>
                            <Badge
                              variant="outline"
                              className={`text-[10px] font-semibold ${TASK_APPROVAL_BADGE.PENDING_APPROVAL.badgeClass}`}
                            >
                              {t.requiresManagerApproval
                                ? "Pending Manager Approval"
                                : "Self-Task Pending"}
                            </Badge>
                          </div>
                          <Link
                            href={`/tasks/${t.id}`}
                            className="block text-sm font-semibold text-slate-900 hover:text-[#0F766E]"
                          >
                            {t.title}
                          </Link>
                          <div className="text-xs text-slate-600">
                            {t.requiresManagerApproval ? (
                              <>
                                Assigned by{" "}
                                <span className="font-medium text-slate-900">
                                  {t.creator?.name ?? "Peer"}
                                </span>{" "}
                                to{" "}
                                <span className="font-medium text-[#115E59]">
                                  {assigneeNames}
                                </span>
                              </>
                            ) : (
                              <>
                                Self-task requested by{" "}
                                <span className="font-medium text-slate-900">
                                  {t.creator?.name ??
                                    t.assignee?.name ??
                                    "Team Member"}
                                </span>
                              </>
                            )}{" "}
                            · {t.orgUnit.name} ·{" "}
                            <span className="font-mono font-semibold">
                              {t.estimatedHours}h
                            </span>{" "}
                            · Window {t.startDate} → {t.dueDate}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <Button
                            type="button"
                            size="sm"
                            disabled={busy}
                            onClick={() =>
                              handleTaskApprovalDecision(t.id, "APPROVE")
                            }
                            data-testid={`approve-task-${t.code}`}
                            className="h-8 bg-emerald-600 hover:bg-emerald-700 text-white text-xs gap-1"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Approve
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() =>
                              handleTaskApprovalDecision(t.id, "REJECT")
                            }
                            data-testid={`reject-task-${t.code}`}
                            className="h-8 border-rose-200 text-rose-700 hover:bg-rose-50 text-xs"
                          >
                            Reject
                          </Button>
                        </div>
                      </div>

                      <input
                        type="text"
                        value={approvalNotes[t.id] ?? ""}
                        onChange={(e) =>
                          setApprovalNotes((prev) => ({
                            ...prev,
                            [t.id]: e.target.value,
                          }))
                        }
                        placeholder="Optional decision / rejection note..."
                        className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      ) : viewMode === "table" ? (
        <Card className="border-slate-200 shadow-xs">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm font-semibold text-slate-900">
                Tasks ({tasks.length})
              </CardTitle>
              {loadingList && (
                <span className="text-xs text-slate-400">Refreshing...</span>
              )}
            </div>
          </CardHeader>
          <CardContent>
            <div className="rounded-lg border border-slate-200 overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50/80">
                  <TableRow>
                    <TableHead className="w-[100px]">Code</TableHead>
                    <TableHead>Title &amp; Skills</TableHead>
                    <TableHead>Team</TableHead>
                    <TableHead>Assignee</TableHead>
                    <TableHead>Priority</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Est.</TableHead>
                    <TableHead>Due Date</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tasks.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={8}
                        className="text-center py-10 text-sm text-slate-500"
                      >
                        <div className="flex flex-col items-center justify-center gap-2.5">
                          <span>No tasks match the current filters.</span>
                          {canCreate && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={openCreateModal}
                              className="h-8 text-xs gap-1.5 border-teal-200 text-[#0F766E] hover:bg-[#F0FDFA]"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              Create Task
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : (
                    tasks.map((t) => {
                      const overdue = isOverdueTask(t, todayIso);
                      return (
                        <TableRow key={t.id} className="hover:bg-slate-50/70">
                          <TableCell className="font-mono text-xs font-semibold">
                            <Link
                              href={`/tasks/${t.id}`}
                              className="text-[#0F766E] hover:underline"
                            >
                              {t.code}
                            </Link>
                          </TableCell>
                          <TableCell>
                            <Link
                              href={`/tasks/${t.id}`}
                              className="font-medium text-xs text-slate-900 hover:text-[#0F766E] block"
                            >
                              {t.title}
                            </Link>
                            <div className="flex flex-wrap gap-1 mt-1">
                              {(() => {
                                const typeMeta =
                                  TASK_TYPE_META[t.taskType] ??
                                  TASK_TYPE_META.OTHERS;
                                return (
                                  <Badge
                                    variant="outline"
                                    className={`text-[10px] px-1.5 py-0 h-4 ${typeMeta.badgeClass}`}
                                  >
                                    {typeMeta.label}
                                  </Badge>
                                );
                              })()}
                              {t.approvalStatus !== "APPROVED" && (
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] px-1.5 py-0 h-4 ${TASK_APPROVAL_BADGE[t.approvalStatus].badgeClass}`}
                                >
                                  {t.approvalStatus === "PENDING_APPROVAL" &&
                                  t.requiresManagerApproval
                                    ? "Pending Manager Approval"
                                    : TASK_APPROVAL_BADGE[t.approvalStatus]
                                        .label}
                                </Badge>
                              )}
                              {t.wasRecommended && (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] px-1.5 py-0 h-4 bg-[#F0FDFA] text-[#0F766E] border-teal-200"
                                >
                                  Smart Assigned
                                </Badge>
                              )}
                              {t.requiredSkills.map((rs) => (
                                <Badge
                                  key={rs.id}
                                  variant="secondary"
                                  className="text-[10px] px-1.5 py-0 h-4 bg-slate-100 text-slate-600"
                                >
                                  {rs.skill.name} ≥{rs.minProficiency}
                                </Badge>
                              ))}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs text-slate-600">
                            {t.orgUnit.name}
                          </TableCell>
                          <TableCell className="text-xs text-slate-700">
                            {(() => {
                              const list =
                                t.assignees && t.assignees.length > 0
                                  ? t.assignees
                                  : t.assignee
                                    ? [
                                        {
                                          userId: t.assignee.id,
                                          allocatedHours: t.estimatedHours,
                                          user: t.assignee,
                                        },
                                      ]
                                    : [];
                              if (list.length === 0) {
                                return (
                                  <span className="text-slate-400 italic">
                                    Unassigned
                                  </span>
                                );
                              }
                              if (list.length === 1) {
                                return (
                                  <div>
                                    <div className="font-medium">
                                      {list[0].user.name}
                                    </div>
                                    <div className="text-[10px] text-slate-400">
                                      {list[0].user.employeeCode}
                                    </div>
                                  </div>
                                );
                              }
                              return (
                                <div className="space-y-0.5">
                                  <div className="font-medium">
                                    {list.map((a) => a.user.name).join(", ")}
                                  </div>
                                  <div className="text-[10px] text-[#0F766E] font-medium">
                                    {list.length} members · {list[0].allocatedHours}h each
                                  </div>
                                </div>
                              );
                            })()}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant="outline"
                              className={`text-[10px] font-semibold ${PRIORITY_BADGE[t.priority]}`}
                            >
                              {t.priority}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant="outline"
                              className={`text-[10px] font-semibold ${STATUS_BADGE[t.status]}`}
                            >
                              {t.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs text-slate-700">
                            <div>{t.estimatedHours}h</div>
                            {t.assignees && t.assignees.length > 1 && (
                              <div className="text-[10px] text-slate-400">
                                {t.assignees[0].allocatedHours}h × {t.assignees.length}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={
                                  overdue
                                    ? "text-rose-700 font-semibold"
                                    : "text-slate-600"
                                }
                              >
                                {t.dueDate}
                              </span>
                              {overdue && (
                                <Badge
                                  variant="destructive"
                                  className="text-[10px] px-1.5 py-0 h-4"
                                >
                                  Overdue
                                </Badge>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-3 xl:grid-cols-5 items-start">
          {BOARD_STATUSES.map((status) => {
            const colTasks = tasks.filter((t) => t.status === status);
            return (
              <Card key={status} className="border-slate-200 bg-slate-50/70">
                <CardHeader className="pb-2 px-3 pt-3">
                  <div className="flex items-center justify-between">
                    <Badge
                      variant="outline"
                      className={`text-[11px] font-semibold ${STATUS_BADGE[status]}`}
                    >
                      {status}
                    </Badge>
                    <span className="text-xs font-semibold text-slate-500">
                      {colTasks.length}
                    </span>
                  </div>
                </CardHeader>
                <CardContent className="px-3 pb-3 space-y-2">
                  {colTasks.map((t) => (
                    <Link
                      key={t.id}
                      href={`/tasks/${t.id}`}
                      className="block rounded-lg border border-slate-200 bg-white p-2.5 hover:border-teal-300 transition-colors shadow-2xs"
                    >
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <span className="font-mono text-[11px] font-semibold text-[#0F766E]">
                          {t.code}
                        </span>
                        <Badge
                          variant="outline"
                          className={`text-[9px] px-1 py-0 h-4 ${PRIORITY_BADGE[t.priority]}`}
                        >
                          {t.priority}
                        </Badge>
                      </div>
                      <div className="text-xs font-medium text-slate-900 line-clamp-2">
                        {t.title}
                      </div>
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        <Badge
                          variant="outline"
                          className={`text-[9px] px-1 py-0 h-4 ${(TASK_TYPE_META[t.taskType] ?? TASK_TYPE_META.OTHERS).badgeClass}`}
                        >
                          {(TASK_TYPE_META[t.taskType] ?? TASK_TYPE_META.OTHERS).label}
                        </Badge>
                        {t.approvalStatus !== "APPROVED" && (
                          <Badge
                            variant="outline"
                            className={`text-[9px] px-1 py-0 h-4 ${TASK_APPROVAL_BADGE[t.approvalStatus].badgeClass}`}
                          >
                            {t.approvalStatus === "PENDING_APPROVAL" &&
                            t.requiresManagerApproval
                              ? "Pending Mgr Approval"
                              : TASK_APPROVAL_BADGE[t.approvalStatus].label}
                          </Badge>
                        )}
                      </div>
                      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 gap-2">
                        <span className="truncate">
                          {t.assignees && t.assignees.length > 1
                            ? `${t.assignees[0].user.name} +${t.assignees.length - 1}`
                            : t.assignee?.name ?? "Unassigned"}
                        </span>
                        <span className="font-mono shrink-0">
                          {t.assignees && t.assignees.length > 1
                            ? `${t.estimatedHours}h (${t.assignees[0].allocatedHours}h ea)`
                            : `${t.estimatedHours}h`}
                        </span>
                      </div>
                    </Link>
                  ))}
                  {colTasks.length === 0 && (
                    <div className="text-center py-4 text-xs text-slate-400">
                      No tasks
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create Task + Smart Assign Modal */}
      {showCreateModal && canCreate && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create Task"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 overflow-y-auto backdrop-blur-[1px]"
        >
          <Card className="w-full max-w-2xl border-slate-200 bg-white shadow-xl my-8 max-h-[92vh] overflow-y-auto">
            <CardHeader className="flex flex-row items-center justify-between pb-3 border-b border-slate-100 sticky top-0 bg-white z-10">
              <div>
                <CardTitle className="text-base font-semibold text-slate-900">
                  Create Task &amp; Smart Suggest Assignee
                </CardTitle>
                <CardDescription className="text-xs">
                  Assign to direct reports, lower-hierarchy members, or peers
                  (non-manager assignments automatically notify the assignee&apos;s
                  reporting manager for approval)
                </CardDescription>
              </div>
              <button
                type="button"
                aria-label="Close Create Task Modal"
                onClick={closeCreateModal}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </CardHeader>

            <CardContent className="pt-4">
              <form onSubmit={handleCreateTask} className="space-y-4">
                {createError && (
                  <div
                    role="alert"
                    className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
                  >
                    {createError}
                  </div>
                )}

                <div>
                  <label
                    htmlFor="task-title"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Task Title
                  </label>
                  <input
                    id="task-title"
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Implement SSO token refresh audit"
                    className="w-full rounded-md border border-slate-200 px-3 py-1.5 text-sm focus:border-[#0F766E] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="task-desc"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Description
                  </label>
                  <textarea
                    id="task-desc"
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Acceptance criteria and context..."
                    className="w-full rounded-md border border-slate-200 px-3 py-1.5 text-sm focus:border-[#0F766E] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="task-org"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Org Unit / Team
                    </label>
                    <select
                      id="task-org"
                      required
                      value={orgUnitId}
                      onChange={(e) => {
                        setOrgUnitId(e.target.value);
                        setRecommendations([]);
                        setHasEvaluatedRecommend(false);
                      }}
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
                      htmlFor="task-type"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Task Type <span className="text-rose-600">*</span>
                    </label>
                    <select
                      id="task-type"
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
                      htmlFor="task-priority"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Priority
                    </label>
                    <select
                      id="task-priority"
                      value={priority}
                      onChange={(e) =>
                        setPriority(e.target.value as TaskPriority)
                      }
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
                      htmlFor="task-hours"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Estimated Hours
                    </label>
                    <input
                      id="task-hours"
                      type="number"
                      min={0.5}
                      max={500}
                      step={0.5}
                      required
                      value={estimatedHours}
                      onChange={(e) =>
                        setEstimatedHours(Number(e.target.value))
                      }
                      className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="task-start"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Start Date
                    </label>
                    <input
                      id="task-start"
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
                      htmlFor="task-due"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Due Date
                    </label>
                    <input
                      id="task-due"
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
                    data-testid="same-day-critical-notice"
                    className="rounded-lg border border-rose-200 bg-rose-50/80 px-3 py-2 text-xs text-rose-900 space-y-1"
                  >
                    <div className="font-semibold flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 text-rose-600 shrink-0" />
                      Same-Day Deadline — Auto-Flagged as CRITICAL
                    </div>
                    <p>
                      Tasks due on the same day are automatically promoted to{" "}
                      <span className="font-semibold">CRITICAL</span> priority and
                      trigger a leadership notification one level higher.
                    </p>
                    {isCoordSameDayClass && (
                      <p className="font-medium text-amber-900">
                        Academic Coordinator Class Rule: This Teaching task will
                        also require HOD approval before activation and notify the
                        Centre Director.
                      </p>
                    )}
                  </div>
                )}

                {/* Required Skills Picker */}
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

                  {/* Editable Custom Skill Name Input */}
                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200/70">
                    <input
                      type="text"
                      aria-label="New Skill Name"
                      data-testid="new-skill-name-input"
                      value={newSkillName}
                      onChange={(e) => setNewSkillName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleCreateAndAddSkill();
                        }
                      }}
                      placeholder="Or type a custom skill name (e.g. System Design)..."
                      className="flex-1 min-w-[180px] rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-400 focus:outline-none"
                    />
                    <input
                      type="text"
                      aria-label="New Skill Category"
                      value={newSkillCategory}
                      onChange={(e) => setNewSkillCategory(e.target.value)}
                      placeholder="Category"
                      className="w-28 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-400 focus:outline-none"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={creatingSkill}
                      data-testid="create-add-skill-btn"
                      onClick={() => void handleCreateAndAddSkill()}
                      className="h-8 text-xs bg-white"
                    >
                      {creatingSkill ? "Adding..." : "Create & Add"}
                    </Button>
                  </div>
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

                {/* Smart Suggest Assignees Panel */}
                <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-3 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-teal-950 flex items-center gap-1.5">
                        <Sparkles className="h-3.5 w-3.5 text-[#0F766E]" />
                        Explainable Smart Assignment
                      </div>
                      <p className="text-[11px] text-slate-600">
                        Scores candidates on Skill Match (45%), Available
                        Capacity (40%), and Overdue Risk (−15%)
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      disabled={loadingRecommend}
                      onClick={handleSmartSuggest}
                      data-testid="smart-suggest-btn"
                      className="h-8 bg-[#0F766E] hover:bg-[#115E59] text-white text-xs gap-1.5"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {loadingRecommend
                        ? "Evaluating..."
                        : "Smart Suggest Assignees"}
                    </Button>
                  </div>

                  {recommendError && (
                    <p className="text-xs text-rose-700">{recommendError}</p>
                  )}

                  {hasEvaluatedRecommend &&
                    recommendations.length === 0 &&
                    !recommendError && (
                      <p className="text-xs text-slate-600 bg-white rounded border border-slate-200 px-3 py-2">
                        No eligible active assignees found in this org unit
                        scope.
                      </p>
                    )}

                  {recommendations.length > 0 && (
                    <div
                      data-testid="smart-recommendations-list"
                      className="space-y-2"
                    >
                      {recommendations.map((cand, idx) => {
                        const isSelected = assigneeIds.includes(cand.userId);
                        return (
                          <div
                            key={cand.userId}
                            className={`rounded-lg border p-2.5 bg-white transition-colors ${
                              isSelected
                                ? "border-[#0F766E] ring-1 ring-teal-300"
                                : "border-slate-200"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-xs font-bold text-[#0F766E]">
                                    #{idx + 1}
                                  </span>
                                  <span className="text-xs font-semibold text-slate-900">
                                    {cand.name}
                                  </span>
                                  <span className="font-mono text-[11px] text-slate-400">
                                    {cand.employeeCode}
                                  </span>
                                  <Badge className="bg-[#0F766E] text-white text-[10px] px-1.5 py-0 h-4 hover:bg-[#0F766E]">
                                    Match {cand.compositeScore}/100
                                  </Badge>
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] px-1.5 py-0 h-4"
                                  >
                                    Proj. {cand.projectedUtilizationPct.toFixed(0)}%
                                  </Badge>
                                  {cand.requiresManagerApproval && (
                                    <Badge
                                      variant="outline"
                                      className="text-[10px] px-1.5 py-0 h-4 bg-amber-50 text-amber-800 border-amber-300"
                                    >
                                      Mgr Approval (
                                      {cand.managerName ?? "Academic Head"})
                                    </Badge>
                                  )}
                                </div>
                                <div className="flex flex-wrap gap-1 mt-1.5">
                                  {cand.reasons.map((r) => (
                                    <span
                                      key={r}
                                      className="inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-700"
                                    >
                                      {r}
                                    </span>
                                  ))}
                                </div>
                              </div>

                              <Button
                                type="button"
                                size="sm"
                                variant={isSelected ? "default" : "outline"}
                                onClick={() => handleSelectRecommended(cand)}
                                className={`h-7 px-2.5 text-xs shrink-0 ${
                                  isSelected
                                    ? "bg-[#0F766E] hover:bg-[#115E59] text-white"
                                    : ""
                                }`}
                              >
                                {isSelected ? "Selected" : "Select"}
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Multi-Assignee Selector + Self-Task / External Manager Approval Info */}
                <div className="space-y-3">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                      <label
                        htmlFor="task-assignee-search"
                        className="block text-xs font-medium text-slate-700"
                      >
                        Assignees ({assigneeIds.length} selected)
                      </label>
                      {assigneeIds.length > 0 && (
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-medium text-[#0F766E] bg-[#F0FDFA] border border-teal-200 rounded px-2 py-0.5">
                            {estimatedHours}h split → {perAssigneePreviewHours}h per person
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setAssigneeIds([]);
                              setWasRecommended(false);
                            }}
                            className="text-[11px] text-slate-500 hover:text-slate-800 underline"
                          >
                            Clear
                          </button>
                        </div>
                      )}
                    </div>

                    <input
                      id="task-assignee-search"
                      type="text"
                      value={assigneeFilterQuery}
                      onChange={(e) => setAssigneeFilterQuery(e.target.value)}
                      placeholder="Filter eligible peers or team members by name or code..."
                      className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs mb-2"
                    />

                    <div
                      data-testid="task-assignee-multiselect"
                      className="max-h-44 overflow-y-auto rounded-md border border-slate-200 bg-white divide-y divide-slate-100"
                    >
                      {filteredModalUsers.map((u) => {
                        const checked = assigneeIds.includes(u.id);
                        return (
                          <label
                            key={u.id}
                            data-testid={`assignee-option-${u.employeeCode}`}
                            className={`flex items-center justify-between px-2.5 py-1.5 text-xs cursor-pointer hover:bg-slate-50 gap-2 ${
                              checked ? "bg-teal-50/50" : ""
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleAssignee(u.id, false)}
                                className="rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E] shrink-0"
                              />
                              <span className="min-w-0">
                                <span className="font-medium text-slate-900">
                                  {u.name}
                                </span>{" "}
                                <span className="font-mono text-[11px] text-slate-400">
                                  {u.employeeCode} ·{" "}
                                  {SYSTEM_ROLE_LABELS[u.systemRole]}
                                </span>
                                {u.managerName && (
                                  <span className="block text-[10px] text-slate-500 truncate">
                                    Reports to: {u.managerName}
                                  </span>
                                )}
                              </span>
                            </span>
                            <span className="flex items-center gap-1.5 shrink-0">
                              {u.requiresManagerApproval && (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] px-1.5 py-0 h-4 bg-amber-50 text-amber-800 border-amber-300"
                                >
                                  Mgr Approval
                                </Badge>
                              )}
                              {checked && (
                                <span className="font-mono text-[11px] font-semibold text-[#0F766E]">
                                  {perAssigneePreviewHours}h
                                </span>
                              )}
                            </span>
                          </label>
                        );
                      })}
                    </div>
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
                          for{" "}
                          <span className="font-semibold">
                            {TASK_TYPE_META[taskType].label}
                          </span>
                          . This task will be approved immediately upon creation.
                        </p>
                      ) : (
                        <p>
                          This task will be created with{" "}
                          <span className="font-semibold">Pending Approval</span>{" "}
                          status and routed to{" "}
                          <span className="font-semibold">
                            {currentUserManagerName ?? "your manager"}
                          </span>
                          . It will count toward official utilization once
                          approved.
                        </p>
                      )}
                    </div>
                  )}

                  {selectedExternalUsers.length > 0 && (
                    <div
                      data-testid="external-approval-notice"
                      className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 space-y-1"
                    >
                      <div className="font-semibold flex items-center gap-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-700" />
                        Reporting Manager Approval Required
                      </div>
                      <p>
                        {selectedExternalUsers.map((u) => (
                          <span key={u.id} className="block">
                            Will notify{" "}
                            <span className="font-semibold">{u.name}</span>&apos;s
                            manager (
                            <span className="font-semibold">
                              {u.managerName ?? "Academic Head"}
                            </span>
                            ) for approval before counting toward workload.
                          </span>
                        ))}
                      </p>
                    </div>
                  )}

                  {needsOverrideReason && (
                    <div>
                      <label
                        htmlFor="task-override"
                        className="block text-xs font-medium text-amber-800 mb-1"
                      >
                        Override Reason (Required)
                      </label>
                      <input
                        id="task-override"
                        type="text"
                        required
                        value={overrideReason}
                        onChange={(e) => setOverrideReason(e.target.value)}
                        placeholder="Why override the top suggestion?"
                        className="w-full rounded-md border border-amber-300 bg-amber-50/40 px-2.5 py-1.5 text-sm focus:border-amber-500 focus:outline-none"
                      />
                    </div>
                  )}
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={closeCreateModal}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={creating}
                    data-testid="submit-create-task"
                    className="bg-[#0F766E] hover:bg-[#115E59] text-white"
                  >
                    {creating ? "Creating..." : "Create Task"}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Level-2 Critical Task Justification Modal */}
      {showEscalationModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Critical Task Assignment — Justification Required"
          data-testid="critical-escalation-modal"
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
                priority task due within 24 hours triggers a{" "}
                <span className="font-semibold">Level-2 Escalation</span>{" "}
                notification to your reporting manager / Admin.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-4 space-y-3">
              {escalationModalError && (
                <div className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {escalationModalError}
                </div>
              )}
              <div>
                <label
                  htmlFor="critical-justification-input"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Reason / Justification <span className="text-rose-600">*</span>
                </label>
                <textarea
                  id="critical-justification-input"
                  rows={3}
                  value={criticalJustification}
                  onChange={(e) => setCriticalJustification(e.target.value)}
                  placeholder="Explain why this urgent <= 24h assignment is required..."
                  className="w-full rounded-md border border-slate-200 px-3 py-2 text-xs focus:border-rose-500 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={creating}
                  onClick={() => setShowEscalationModal(false)}
                >
                  Go Back
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={creating}
                  data-testid="confirm-escalation-submit"
                  onClick={() => {
                    if (!criticalJustification.trim()) {
                      setEscalationModalError(
                        "Reason / Justification is required before submitting."
                      );
                      return;
                    }
                    setEscalationModalError(null);
                    submitTaskCreation(criticalJustification);
                  }}
                  className="bg-rose-600 hover:bg-rose-700 text-white text-xs"
                >
                  {creating ? "Escalating & Creating..." : "Confirm & Escalate"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Auto-Approval Rules Drawer */}
      {showRulesDrawer && isManagerOrLead && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Auto-Approval Rules"
          data-testid="auto-approval-rules-drawer"
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]"
          onClick={() => setShowRulesDrawer(false)}
        >
          <div
            className="w-full max-w-md h-full bg-white shadow-2xl border-l border-slate-200 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 bg-slate-50/70">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Self-Task Auto-Approval Rules
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configure which Task Types self-created by your direct
                  reports are auto-approved without manual queue review.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close Auto-Approval Rules"
                onClick={() => setShowRulesDrawer(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {rulesMessage && (
                <div
                  role="status"
                  className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
                >
                  {rulesMessage}
                </div>
              )}

              {TASK_TYPE_OPTIONS.map((opt) => {
                const rule = autoRules.find((r) => r.taskType === opt.value);
                const enabled = rule?.autoApprove ?? false;
                const busy = savingRuleType === opt.value;
                return (
                  <div
                    key={opt.value}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 bg-white"
                  >
                    <div>
                      <Badge
                        variant="outline"
                        className={`text-[11px] font-medium ${opt.badgeClass}`}
                      >
                        {opt.label}
                      </Badge>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {enabled
                          ? "Direct reports' self-tasks auto-approve immediately."
                          : "Routed to Task Approvals queue for review."}
                      </p>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      aria-label={`Toggle auto-approve for ${opt.label}`}
                      data-testid={`auto-rule-toggle-${opt.value}`}
                      disabled={busy}
                      onClick={() => handleToggleAutoRule(opt.value, !enabled)}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                        enabled ? "bg-[#0F766E]" : "bg-slate-200"
                      } disabled:opacity-50`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                          enabled ? "translate-x-5" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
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
