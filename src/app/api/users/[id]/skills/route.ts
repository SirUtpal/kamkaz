import { NextResponse } from "next/server";
import { z } from "zod";
import { isAcademicHead } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { getAccessibleUserIds, requireAuth } from "@/lib/rbac";
import { canManageUserSkills } from "@/lib/skills-auth";

const upsertUserSkillSchema = z
  .object({
    skillId: z.string().min(1).optional(),
    name: z.string().trim().min(2, "Skill name must be at least 2 characters").max(80).optional(),
    category: z.string().trim().min(1).max(60).optional(),
    proficiency: z.number().int().min(1).max(5).default(3),
  })
  .refine((d) => Boolean(d.skillId || d.name), {
    message: "Provide either skillId or a new skill name",
  });

const patchUserSkillSchema = z.object({
  skillId: z.string().min(1, "skillId is required"),
  proficiency: z.number().int().min(1).max(5),
});

async function loadTargetSkills(userId: string) {
  return prisma.userSkill.findMany({
    where: { userId },
    select: {
      id: true,
      skillId: true,
      proficiency: true,
      skill: {
        select: {
          id: true,
          name: true,
          category: true,
        },
      },
    },
    orderBy: [{ proficiency: "desc" }, { skill: { name: "asc" } }],
  });
}

async function authorizeSkillMutation(
  actor: { id: string; systemRole: import("@prisma/client").SystemRole },
  targetUserId: string
) {
  const [targetUser, accessibleUserIds] = await Promise.all([
    prisma.user.findUnique({
      where: { id: targetUserId },
      select: {
        id: true,
        name: true,
        systemRole: true,
        managerId: true,
        isActive: true,
      },
    }),
    isAcademicHead(actor.systemRole)
      ? Promise.resolve<string[]>([])
      : getAccessibleUserIds(actor.id),
  ]);

  if (!targetUser || !targetUser.isActive) {
    return {
      error: NextResponse.json({ error: "Target user not found" }, { status: 404 }),
      targetUser: null,
    };
  }

  const allowed = canManageUserSkills(actor, targetUser, accessibleUserIds);
  if (!allowed) {
    return {
      error: NextResponse.json(
        {
          error:
            targetUser.id === actor.id
              ? "Forbidden: only the Academic Head can edit their own skills"
              : "Forbidden: you can only manage skills for team members under your reporting scope",
        },
        { status: 403 }
      ),
      targetUser: null,
    };
  }

  return { error: null, targetUser };
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const accessibleUserIds = isAcademicHead(auth.user.systemRole)
    ? [id]
    : await getAccessibleUserIds(auth.user.id);

  if (id !== auth.user.id && !accessibleUserIds.includes(id)) {
    return NextResponse.json(
      { error: "Forbidden: target user is outside your scope" },
      { status: 403 }
    );
  }

  const skills = await loadTargetSkills(id);
  return NextResponse.json({ skills });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const authz = await authorizeSkillMutation(auth.user, id);
  if (authz.error) return authz.error;

  const body = await request.json().catch(() => null);
  const parsed = upsertUserSkillSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid skill payload" },
      { status: 400 }
    );
  }

  const { skillId, name, category, proficiency } = parsed.data;
  let resolvedSkillId = skillId ?? null;

  if (resolvedSkillId) {
    const existingSkill = await prisma.skill.findUnique({
      where: { id: resolvedSkillId },
      select: { id: true },
    });
    if (!existingSkill) {
      return NextResponse.json({ error: "Selected skill not found" }, { status: 404 });
    }
  } else if (name) {
    const existingByName = await prisma.skill.findFirst({
      where: { name: { equals: name, mode: "insensitive" } },
      select: { id: true },
    });
    if (existingByName) {
      resolvedSkillId = existingByName.id;
    } else {
      const createdSkill = await prisma.skill.create({
        data: { name, category: category || "Custom" },
        select: { id: true },
      });
      resolvedSkillId = createdSkill.id;
    }
  }

  if (!resolvedSkillId) {
    return NextResponse.json({ error: "Unable to resolve skill" }, { status: 400 });
  }

  const userSkill = await prisma.userSkill.upsert({
    where: {
      userId_skillId: {
        userId: id,
        skillId: resolvedSkillId,
      },
    },
    update: { proficiency },
    create: {
      userId: id,
      skillId: resolvedSkillId,
      proficiency,
    },
    select: {
      id: true,
      skillId: true,
      proficiency: true,
      skill: { select: { id: true, name: true, category: true } },
    },
  });

  const skills = await loadTargetSkills(id);
  return NextResponse.json({ userSkill, skills });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const authz = await authorizeSkillMutation(auth.user, id);
  if (authz.error) return authz.error;

  const body = await request.json().catch(() => null);
  const parsed = patchUserSkillSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid proficiency update" },
      { status: 400 }
    );
  }

  const updated = await prisma.userSkill.updateMany({
    where: { userId: id, skillId: parsed.data.skillId },
    data: { proficiency: parsed.data.proficiency },
  });

  if (updated.count === 0) {
    return NextResponse.json(
      { error: "Skill tag not found on this employee" },
      { status: 404 }
    );
  }

  const skills = await loadTargetSkills(id);
  return NextResponse.json({ skills });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const authz = await authorizeSkillMutation(auth.user, id);
  if (authz.error) return authz.error;

  const { searchParams } = new URL(request.url);
  let skillId = searchParams.get("skillId");
  if (!skillId) {
    const body = await request.json().catch(() => null);
    if (body && typeof body.skillId === "string") {
      skillId = body.skillId;
    }
  }

  if (!skillId) {
    return NextResponse.json({ error: "skillId is required" }, { status: 400 });
  }

  await prisma.userSkill.deleteMany({
    where: { userId: id, skillId },
  });

  const skills = await loadTargetSkills(id);
  return NextResponse.json({ skills });
}
