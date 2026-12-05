import { NextResponse } from "next/server";
import { z } from "zod";
import { parseDateParam } from "@/lib/capacity";
import { parseNaturalLanguageTask } from "@/lib/nl-task-assign";
import { prisma } from "@/lib/prisma";
import { getAccessibleOrgUnitIds, requireAuth } from "@/lib/rbac";
import { recommendAssigneesForTask } from "@/lib/smart-assign";

const nlSuggestSchema = z.object({
  prompt: z
    .string()
    .trim()
    .min(3, "Enter a natural-language task description")
    .max(2000),
  referenceDate: z.string().min(10).optional(),
  orgUnitId: z.string().min(1).optional(),
});

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  const parsed = nlSuggestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid NL task request" },
      { status: 400 }
    );
  }

  const accessibleOrgUnitIds = await getAccessibleOrgUnitIds(auth.user.id);
  if (
    parsed.data.orgUnitId &&
    !accessibleOrgUnitIds.includes(parsed.data.orgUnitId)
  ) {
    return NextResponse.json(
      { error: "Forbidden: requested orgUnitId is outside your scope" },
      { status: 403 }
    );
  }

  const [orgUnits, skills] = await Promise.all([
    prisma.orgUnit.findMany({
      where: { id: { in: accessibleOrgUnitIds } },
      select: { id: true, code: true, name: true, type: true, parentId: true },
      orderBy: [{ type: "asc" }, { name: "asc" }],
    }),
    prisma.skill.findMany({
      select: { id: true, name: true, category: true },
      orderBy: [{ category: "asc" }, { name: "asc" }],
    }),
  ]);

  const refDate = parsed.data.referenceDate
    ? parseDateParam(parsed.data.referenceDate) ?? new Date()
    : new Date();

  const extractedTask = parseNaturalLanguageTask({
    prompt: parsed.data.prompt,
    referenceDate: refDate,
    skills,
    orgUnits,
    defaultOrgUnitId: parsed.data.orgUnitId,
  });

  if (parsed.data.orgUnitId) {
    const overrideUnit = orgUnits.find((u) => u.id === parsed.data.orgUnitId);
    if (overrideUnit) {
      extractedTask.orgUnitId = overrideUnit.id;
      extractedTask.matchedOrgUnitName = overrideUnit.name;
    }
  }

  const startDate = parseDateParam(extractedTask.startDate);
  const dueDate = parseDateParam(extractedTask.dueDate);
  if (!startDate || !dueDate || !extractedTask.orgUnitId) {
    return NextResponse.json(
      { error: "Unable to resolve valid task dates or accessible Org Unit" },
      { status: 400 }
    );
  }

  const suggestions =
    (await recommendAssigneesForTask({
      actorUserId: auth.user.id,
      orgUnitId: extractedTask.orgUnitId,
      estimatedHours: extractedTask.estimatedHours,
      startDate,
      dueDate,
      requiredSkills: extractedTask.requiredSkills,
    })) ?? [];

  const candidateIds = suggestions.map((s) => s.userId);
  const candidateSkills =
    candidateIds.length > 0
      ? await prisma.userSkill.findMany({
          where: { userId: { in: candidateIds } },
          select: {
            userId: true,
            skillId: true,
            proficiency: true,
            skill: { select: { name: true, category: true } },
          },
          orderBy: [{ proficiency: "desc" }],
        })
      : [];

  const skillsMap = new Map<
    string,
    Array<{ skillId: string; skillName: string; proficiency: number }>
  >();
  for (const us of candidateSkills) {
    const list = skillsMap.get(us.userId) ?? [];
    list.push({
      skillId: us.skillId,
      skillName: us.skill.name,
      proficiency: us.proficiency,
    });
    skillsMap.set(us.userId, list);
  }

  const enrichedSuggestions = suggestions.slice(0, 6).map((s) => ({
    ...s,
    skills: skillsMap.get(s.userId) ?? [],
  }));

  return NextResponse.json({
    extractedTask,
    suggestions: enrichedSuggestions,
    totalEvaluated: suggestions.length,
  });
}
