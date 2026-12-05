import { OrgUnitType, TaskPriority, TaskType } from "@prisma/client";
import { isSameDayDeadline, toCalendarIsoDate } from "@/lib/task-escalation";

export interface NLSkillOption {
  id: string;
  name: string;
  category: string;
}

export interface NLOrgUnitOption {
  id: string;
  code: string;
  name: string;
  type: OrgUnitType | string;
  parentId?: string | null;
}

export interface ParseNLTaskInput {
  prompt: string;
  referenceDate?: Date | string;
  skills: NLSkillOption[];
  orgUnits: NLOrgUnitOption[];
  defaultOrgUnitId?: string;
}

export interface ExtractedNLSkill {
  skillId: string;
  skillName: string;
  minProficiency: number;
}

export interface ExtractedNLTask {
  title: string;
  description: string;
  taskType: TaskType;
  priority: TaskPriority;
  estimatedHours: number;
  startDate: string;
  dueDate: string;
  isSameDay: boolean;
  orgUnitId: string;
  matchedOrgUnitName: string | null;
  requiredSkills: ExtractedNLSkill[];
  suggestedNewSkills: string[];
  extractionNotes: string[];
}

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

const SKILL_ALIASES: Array<{ skillNameLower: string; pattern: RegExp }> = [
  {
    skillNameLower: "dsa",
    pattern: /\b(?:dsa|data structures?|algorithms?)\b/i,
  },
  {
    skillNameLower: "python",
    pattern: /\bpython\b/i,
  },
  {
    skillNameLower: "java",
    pattern: /\bjava\b(?!script)/i,
  },
  {
    skillNameLower: "computer fundamentals",
    pattern:
      /\b(?:computer fundamentals|operating systems?|dbms|computer networks?)\b/i,
  },
  {
    skillNameLower: "full stack development",
    pattern:
      /\b(?:full[- ]?stack(?:\s+development)?|fsd|frontend|backend|web\s+dev(?:elopment)?|react|next\.?js|node\.?js|typescript)\b/i,
  },
  {
    skillNameLower: "data analytics",
    pattern: /\b(?:data analytics|analytics|power\s*bi|tableau|sql)\b/i,
  },
  {
    skillNameLower: "teaching & pedagogy",
    pattern:
      /\b(?:teaching|pedagogy|workshop|lecture|session|classroom|demo class)\b/i,
  },
  {
    skillNameLower: "campus operations",
    pattern: /\b(?:campus operations|facility|facilities|lab setup|logistics)\b/i,
  },
  {
    skillNameLower: "student success & mentoring",
    pattern:
      /\b(?:student success|mentoring|sst|counseling|counselling|student support)\b/i,
  },
];

const EXTRA_SKILL_TERMS: Array<{ label: string; pattern: RegExp }> = [
  { label: "React", pattern: /\breact(?:\.?js)?\b/i },
  { label: "SQL", pattern: /\bsql\b/i },
  { label: "Node.js", pattern: /\bnode(?:\.?js)?\b/i },
  { label: "TypeScript", pattern: /\btypescript\b/i },
  { label: "AI/ML", pattern: /\b(?:ai\s*\/?\s*ml|machine learning|deep learning)\b/i },
  { label: "English Communication", pattern: /\benglish\s+communication\b/i },
  { label: "System Design", pattern: /\bsystem\s+design\b/i },
  { label: "Kubernetes", pattern: /\bkubernetes\b/i },
  { label: "Docker", pattern: /\bdocker\b/i },
];

const CENTRE_KEYWORDS: Array<{
  centreSlug: string;
  pattern: RegExp;
  label: string;
}> = [
  { centreSlug: "lko", pattern: /\blucknow\b/i, label: "IOI Lucknow" },
  {
    centreSlug: "blr",
    pattern: /\b(?:bengaluru|bangalore|blr)\b/i,
    label: "IOI Bengaluru",
  },
  { centreSlug: "pun", pattern: /\bpune\b/i, label: "IOI Pune" },
  { centreSlug: "noi", pattern: /\bnoida\b/i, label: "IOI Noida" },
];

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function addUtcDaysIso(isoDate: string, daysToAdd: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + daysToAdd));
  return dt.toISOString().slice(0, 10);
}

function extractEstimatedHours(
  prompt: string,
  notes: string[]
): number {
  const hourMatch = prompt.match(
    /(\d+(?:\.\d+)?)\s*(?:-|\s)?(?:hours?|hrs?|h)\b/i
  );
  if (hourMatch) {
    const val = Math.min(500, Math.max(0.5, Number(hourMatch[1])));
    if (Number.isFinite(val)) {
      notes.push(`Estimated effort parsed: ${val}h`);
      return Math.round(val * 100) / 100;
    }
  }

  const dayMatch = prompt.match(/(\d+(?:\.\d+)?)\s*(?:-|\s)?(?:days?|d)\b/i);
  if (dayMatch) {
    const days = Number(dayMatch[1]);
    if (Number.isFinite(days) && days > 0) {
      const hours = Math.min(500, Math.max(0.5, Math.round(days * 8 * 100) / 100));
      notes.push(`Estimated effort parsed: ${days}d (${hours}h)`);
      return hours;
    }
  }

  const minMatch = prompt.match(/(\d+(?:\.\d+)?)\s*(?:minutes?|mins?)\b/i);
  if (minMatch) {
    const mins = Number(minMatch[1]);
    if (Number.isFinite(mins) && mins > 0) {
      const hours = Math.max(0.5, Math.round((mins / 60) * 100) / 100);
      notes.push(`Estimated effort parsed: ${mins}m (${hours}h)`);
      return hours;
    }
  }

  return 8;
}

function extractDueDate(
  prompt: string,
  todayIso: string,
  notes: string[]
): string {
  const isoMatch = prompt.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (isoMatch) {
    const dt = isoMatch[1];
    notes.push(`Explicit due date parsed: ${dt}`);
    return dt >= todayIso ? dt : todayIso;
  }

  if (
    /\b(?:today|same[- ]day|tonight|eod|end of day|this evening)\b/i.test(
      prompt
    )
  ) {
    notes.push(`Same-day deadline detected (${todayIso})`);
    return todayIso;
  }

  if (/\b(?:tomorrow|tmrw|next day)\b/i.test(prompt)) {
    const d = addUtcDaysIso(todayIso, 1);
    notes.push(`Relative deadline "tomorrow" -> ${d}`);
    return d;
  }

  const relDays = prompt.match(
    /\b(?:in|within)\s+(\d+)\s*days?\b|\b(\d+)\s+days?\s+(?:from now|later)\b/i
  );
  if (relDays) {
    const count = Number(relDays[1] ?? relDays[2]);
    if (Number.isFinite(count) && count >= 0) {
      const d = addUtcDaysIso(todayIso, count);
      notes.push(`Relative deadline in ${count} day(s) -> ${d}`);
      return d;
    }
  }

  const relWeeks = prompt.match(/\b(?:in|within)\s+(\d+)\s*weeks?\b/i);
  if (relWeeks) {
    const count = Number(relWeeks[1]);
    if (Number.isFinite(count) && count > 0) {
      const d = addUtcDaysIso(todayIso, count * 7);
      notes.push(`Relative deadline in ${count} week(s) -> ${d}`);
      return d;
    }
  }

  const weekdayMatch = prompt.match(
    /\b(this|next|by|on)?\s*(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i
  );
  if (weekdayMatch) {
    const modifier = (weekdayMatch[1] ?? "").toLowerCase();
    const dayName = weekdayMatch[2].toLowerCase();
    const targetDay = WEEKDAYS[dayName];
    const [y, m, day] = todayIso.split("-").map(Number);
    const refUtc = new Date(Date.UTC(y, m - 1, day));
    const refDay = refUtc.getUTCDay();
    let delta = (targetDay - refDay + 7) % 7;
    if (modifier === "next" && delta === 0) {
      delta = 7;
    } else if (modifier === "next" && delta > 0) {
      // keep upcoming target day within the next week (1..7 days) unless today
    }
    const d = addUtcDaysIso(todayIso, delta);
    notes.push(`Weekday deadline (${weekdayMatch[0].trim()}) -> ${d}`);
    return d;
  }

  if (/\bnext week\b/i.test(prompt)) {
    const d = addUtcDaysIso(todayIso, 7);
    notes.push(`Relative deadline "next week" -> ${d}`);
    return d;
  }

  notes.push(`Due date defaulted to today (${todayIso})`);
  return todayIso;
}

function extractTaskType(prompt: string): TaskType {
  if (
    /\b(?:question paper|mock test|exam paper|test paper|quiz|midterm|endsem|paper review|paper setting)\b/i.test(
      prompt
    )
  ) {
    return TaskType.QUESTION_PAPER;
  }
  if (/\b(?:invigilat\w*|proctor\w*|exam duty|hall supervision)\b/i.test(prompt)) {
    return TaskType.INVIGILATION;
  }
  if (
    /\b(?:class|lecture|session|workshop|bootcamp|lab|teaching|pedagogy|demo class|remedial)\b/i.test(
      prompt
    )
  ) {
    return TaskType.TEACHING;
  }
  if (
    /\b(?:server|deploy\w*|bug|api|code review|infra\w*|database|react|next\.?js|portal|lms|software|tech)\b/i.test(
      prompt
    )
  ) {
    return TaskType.TECH_RELATED;
  }
  if (
    /\b(?:student quer\w*|doubt|mentoring|counsel\w*|counselling|grievance|office hours|student support)\b/i.test(
      prompt
    )
  ) {
    return TaskType.STUDENT_QUERY;
  }
  return TaskType.OTHERS;
}

function extractPriority(
  prompt: string,
  isSameDay: boolean,
  notes: string[]
): TaskPriority {
  if (isSameDay) {
    notes.push("Same-day deadline -> priority auto-flagged CRITICAL");
    return TaskPriority.CRITICAL;
  }
  if (
    /\b(?:critical|urgent|asap|emergency|immediately|p0|showstopper|top priority)\b/i.test(
      prompt
    )
  ) {
    notes.push("Urgent/critical language -> CRITICAL priority");
    return TaskPriority.CRITICAL;
  }
  if (/\b(?:high[- ]?priority|important|priority high|p1)\b/i.test(prompt)) {
    notes.push("High-priority keyword detected -> HIGH");
    return TaskPriority.HIGH;
  }
  if (/\b(?:low[- ]?priority|minor|whenever|p3|nice to have)\b/i.test(prompt)) {
    notes.push("Low-priority keyword detected -> LOW");
    return TaskPriority.LOW;
  }
  return TaskPriority.MEDIUM;
}

function extractOrgUnit(
  prompt: string,
  orgUnits: NLOrgUnitOption[],
  defaultOrgUnitId: string | undefined,
  notes: string[]
): { orgUnitId: string; matchedOrgUnitName: string | null } {
  if (orgUnits.length === 0) {
    return { orgUnitId: defaultOrgUnitId ?? "", matchedOrgUnitName: null };
  }

  const matchedCentres = CENTRE_KEYWORDS.filter((c) => c.pattern.test(prompt));
  const mentionsBtech =
    /\b(?:b\.?tech|dsa|python|java|full stack|computer fundamentals|ai[-/ ]?ml|mock test|question paper|core computer|english communication|faculty)\b/i.test(
      prompt
    );
  const mentionsPwSkills = /\b(?:pw\s*skills|data analytics)\b/i.test(prompt);
  const mentionsSst = /\bsst|student success\b/i.test(prompt);
  const mentionsFacility = /\bfacilit\w*|campus ops|infrastructure\b/i.test(
    prompt
  );
  const mentionsCoord = /\bcoordinat\w*|scheduling\b/i.test(prompt);

  let bestUnit: NLOrgUnitOption | null = null;
  let bestScore = 0;

  for (const unit of orgUnits) {
    let score = 0;
    const upperCode = unit.code.toUpperCase();
    const lowerName = unit.name.toLowerCase();

    for (const c of matchedCentres) {
      if (
        upperCode.includes(`-${c.centreSlug.toUpperCase()}`) ||
        lowerName.includes(c.label.toLowerCase()) ||
        lowerName.includes(c.centreSlug === "blr" ? "bengaluru" : c.label.split(" ")[1]?.toLowerCase() ?? "")
      ) {
        score += 20;
      }
    }

    if (mentionsBtech && (upperCode.includes("BTECH") || lowerName.includes("b.tech"))) {
      score += 12;
    }
    if (
      mentionsPwSkills &&
      (upperCode.includes("PWSKILLS") || lowerName.includes("pw skills"))
    ) {
      score += 12;
    }
    if (mentionsSst && (upperCode.includes("-SST") || lowerName.includes("sst"))) {
      score += 12;
    }
    if (
      mentionsFacility &&
      (upperCode.includes("-FAC") || lowerName.includes("facilities"))
    ) {
      score += 12;
    }
    if (
      mentionsCoord &&
      (upperCode.includes("-COORD") || lowerName.includes("coordination"))
    ) {
      score += 12;
    }

    // Word match bonus for specific vertical/team unit names
    if (
      unit.type === "VERTICAL" ||
      unit.type === "SUB_VERTICAL" ||
      unit.type === "TEAM" ||
      unit.type === "SUB_TEAM"
    ) {
      score += 2;
    }

    if (score > bestScore) {
      bestScore = score;
      bestUnit = unit;
    }
  }

  if (bestUnit && bestScore >= 12) {
    notes.push(`Matched Org Unit: ${bestUnit.name}`);
    return { orgUnitId: bestUnit.id, matchedOrgUnitName: bestUnit.name };
  }

  const preferred =
    orgUnits.find((u) => u.id === defaultOrgUnitId) ??
    orgUnits.find(
      (u) =>
        u.type === "VERTICAL" ||
        u.type === "SUB_VERTICAL" ||
        u.type === "TEAM"
    ) ??
    orgUnits[0];

  return {
    orgUnitId: preferred.id,
    matchedOrgUnitName: preferred.name,
  };
}

function extractSkills(
  prompt: string,
  skills: NLSkillOption[],
  notes: string[]
): {
  requiredSkills: ExtractedNLSkill[];
  suggestedNewSkills: string[];
} {
  const highProficiency =
    /\b(?:strong|expert|advanced|senior|proficient|mastery)\b/i.test(prompt);
  const minProficiency = highProficiency ? 4 : 3;

  const matched = new Map<string, ExtractedNLSkill>();

  // 1. Direct skill catalog name matches
  for (const s of skills) {
    const exactRegex = new RegExp(`\\b${escapeRegex(s.name)}\\b`, "i");
    if (exactRegex.test(prompt)) {
      matched.set(s.id, {
        skillId: s.id,
        skillName: s.name,
        minProficiency,
      });
    }
  }

  // 2. Alias matches into existing DB catalog skills
  const skillByLowerName = new Map(
    skills.map((s) => [s.name.toLowerCase(), s])
  );
  for (const alias of SKILL_ALIASES) {
    if (!alias.pattern.test(prompt)) continue;
    const found = skillByLowerName.get(alias.skillNameLower);
    if (found && !matched.has(found.id)) {
      matched.set(found.id, {
        skillId: found.id,
        skillName: found.name,
        minProficiency,
      });
    }
  }

  const requiredSkills = Array.from(matched.values());
  if (requiredSkills.length > 0) {
    notes.push(
      `Matched skills: ${requiredSkills
        .map((s) => `${s.skillName} (≥${s.minProficiency}/5)`)
        .join(", ")}`
    );
  }

  // 3. Detect additional popular skills explicitly mentioned but not yet a standalone DB Skill
  const catalogNamesLower = new Set(skills.map((s) => s.name.toLowerCase()));
  const suggestedNewSkills: string[] = [];
  for (const term of EXTRA_SKILL_TERMS) {
    if (term.pattern.test(prompt) && !catalogNamesLower.has(term.label.toLowerCase())) {
      suggestedNewSkills.push(term.label);
    }
  }

  return { requiredSkills, suggestedNewSkills };
}

function deriveTaskTitle(prompt: string): string {
  let cleaned = prompt.trim().replace(/\s+/g, " ");

  cleaned = cleaned.replace(
    /^(?:please\s+)?(?:assign|create|give|schedule|need|add|make|conduct|prepare)\s+(?:an?|the)?\s*/i,
    ""
  );
  cleaned = cleaned.replace(
    /^\d+(?:\.\d+)?\s*(?:-|\s)?(?:hours?|hrs?|h|days?|d|minutes?|mins?)\s+/i,
    ""
  );

  const cutPatterns = [
    /\s+\bdue\b.*$/i,
    /\s+\bby\s+(?:today|tomorrow|next\b|this\b|monday|tuesday|wednesday|thursday|friday|saturday|sunday|eod|20\d{2}).*$/i,
    /\s+\bto\s+(?:someone|anyone|anybody|a\s+\w+|member|faculty)\b.*$/i,
    /\s+\bat\s+(?:ioi|pw[- ]?ioi)\b.*$/i,
    /\s+\bwith\s+[^,]+?\bskills?\b.*$/i,
  ];
  for (const rx of cutPatterns) {
    cleaned = cleaned.replace(rx, "");
  }

  cleaned = cleaned.replace(/[,:;.\-]+$/g, "").trim();
  if (cleaned.length < 4) {
    const raw = prompt.trim().replace(/\s+/g, " ");
    return raw.length > 72 ? `${raw.slice(0, 69).trim()}...` : raw;
  }

  const capped = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  return capped.length > 96 ? `${capped.slice(0, 93).trim()}...` : capped;
}

/**
 * Pure deterministic natural-language task parser. Extracts structured fields,
 * same-day critical priority flags, accessible OrgUnit matches, and Skill specs
 * without requiring any external LLM API keys.
 */
export function parseNaturalLanguageTask(
  input: ParseNLTaskInput
): ExtractedNLTask {
  const prompt = input.prompt.trim();
  const todayIso =
    toCalendarIsoDate(input.referenceDate ?? new Date()) ??
    new Date().toISOString().slice(0, 10);

  const extractionNotes: string[] = [];

  const startDate = todayIso;
  const dueDate = extractDueDate(prompt, todayIso, extractionNotes);
  const isSameDay = isSameDayDeadline({
    startDate,
    dueDate,
    referenceDate: todayIso,
  });
  const estimatedHours = extractEstimatedHours(prompt, extractionNotes);
  const taskType = extractTaskType(prompt);
  const priority = extractPriority(prompt, isSameDay, extractionNotes);
  const { orgUnitId, matchedOrgUnitName } = extractOrgUnit(
    prompt,
    input.orgUnits,
    input.defaultOrgUnitId,
    extractionNotes
  );
  const { requiredSkills, suggestedNewSkills } = extractSkills(
    prompt,
    input.skills,
    extractionNotes
  );

  const title = deriveTaskTitle(prompt);

  return {
    title,
    description: prompt,
    taskType,
    priority,
    estimatedHours,
    startDate,
    dueDate,
    isSameDay,
    orgUnitId,
    matchedOrgUnitName,
    requiredSkills,
    suggestedNewSkills,
    extractionNotes,
  };
}
