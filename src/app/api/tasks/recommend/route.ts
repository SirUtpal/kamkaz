import { NextResponse } from "next/server";
import { z } from "zod";
import { parseDateParam } from "@/lib/capacity";
import { requireAuth } from "@/lib/rbac";
import { recommendAssigneesForTask } from "@/lib/smart-assign";

const recommendSchema = z.object({
  orgUnitId: z.string().min(1, "OrgUnit is required"),
  estimatedHours: z.number().positive("Estimated hours must be > 0").max(500),
  startDate: z.string().min(10, "Start date is required"),
  dueDate: z.string().min(10, "Due date is required"),
  requiredSkills: z
    .array(
      z.object({
        skillId: z.string().min(1),
        minProficiency: z.number().int().min(1).max(5).default(2),
      })
    )
    .optional()
    .default([]),
});

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  const parsed = recommendSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid recommendation payload" },
      { status: 400 }
    );
  }

  const startDate = parseDateParam(parsed.data.startDate);
  const dueDate = parseDateParam(parsed.data.dueDate);
  if (!startDate || !dueDate) {
    return NextResponse.json(
      { error: "Invalid startDate or dueDate (expected YYYY-MM-DD)" },
      { status: 400 }
    );
  }
  if (dueDate.getTime() < startDate.getTime()) {
    return NextResponse.json(
      { error: "Due date must be on or after start date" },
      { status: 400 }
    );
  }

  const recommendations = await recommendAssigneesForTask({
    actorUserId: auth.user.id,
    orgUnitId: parsed.data.orgUnitId,
    estimatedHours: parsed.data.estimatedHours,
    startDate,
    dueDate,
    requiredSkills: parsed.data.requiredSkills,
  });

  if (recommendations === null) {
    return NextResponse.json(
      { error: "Forbidden: target orgUnitId is outside your scope" },
      { status: 403 }
    );
  }

  return NextResponse.json({
    recommendations: recommendations.slice(0, 5),
    totalEvaluated: recommendations.length,
  });
}
