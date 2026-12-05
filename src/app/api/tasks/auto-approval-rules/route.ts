import { NextResponse } from "next/server";
import { SystemRole, TaskType } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

const updateRuleSchema = z.object({
  taskType: z.nativeEnum(TaskType),
  autoApprove: z.boolean(),
});

export async function GET() {
  const auth = await requireAuth([
    SystemRole.ACADEMIC_HEAD,
    SystemRole.DIRECTOR,
    SystemRole.HOD,
  ]);
  if (auth.error) return auth.error;

  const rows = await prisma.autoApprovalRule.findMany({
    where: { managerId: auth.user.id },
    select: {
      id: true,
      taskType: true,
      autoApprove: true,
      updatedAt: true,
    },
  });

  const byType = new Map(rows.map((r) => [r.taskType, r]));
  const rules = Object.values(TaskType).map((taskType) => {
    const existing = byType.get(taskType);
    return {
      taskType,
      autoApprove: existing?.autoApprove ?? false,
      updatedAt: existing?.updatedAt?.toISOString() ?? null,
    };
  });

  return NextResponse.json({ rules });
}

export async function POST(request: Request) {
  const auth = await requireAuth([
    SystemRole.ACADEMIC_HEAD,
    SystemRole.DIRECTOR,
    SystemRole.HOD,
  ]);
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  const parsed = updateRuleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid rule payload" },
      { status: 400 }
    );
  }

  const rule = await prisma.autoApprovalRule.upsert({
    where: {
      managerId_taskType: {
        managerId: auth.user.id,
        taskType: parsed.data.taskType,
      },
    },
    create: {
      managerId: auth.user.id,
      taskType: parsed.data.taskType,
      autoApprove: parsed.data.autoApprove,
    },
    update: {
      autoApprove: parsed.data.autoApprove,
    },
  });

  return NextResponse.json({
    rule: {
      taskType: rule.taskType,
      autoApprove: rule.autoApprove,
      updatedAt: rule.updatedAt.toISOString(),
    },
  });
}
