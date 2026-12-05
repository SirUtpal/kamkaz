import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

const CreateSkillSchema = z.object({
  name: z.string().trim().min(2, "Skill name must be at least 2 characters").max(80),
  category: z.string().trim().min(1).max(60).optional(),
});

export async function GET() {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const skills = await prisma.skill.findMany({
    orderBy: [{ category: "asc" }, { name: "asc" }],
  });

  return NextResponse.json({ skills });
}

export async function POST(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = CreateSkillSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid skill payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const name = parsed.data.name;
  const category = parsed.data.category || "Custom";

  const existing = await prisma.skill.findFirst({
    where: { name: { equals: name, mode: "insensitive" } },
  });
  if (existing) {
    return NextResponse.json({ skill: existing }, { status: 200 });
  }

  const skill = await prisma.skill.create({
    data: { name, category },
  });

  return NextResponse.json({ skill }, { status: 201 });
}
