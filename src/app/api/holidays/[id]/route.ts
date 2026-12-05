import { NextResponse } from "next/server";
import { SystemRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth([SystemRole.ACADEMIC_HEAD]);
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const existing = await prisma.holiday.findUnique({
    where: { id },
    select: { id: true },
  });

  if (!existing) {
    return NextResponse.json({ error: "Holiday not found" }, { status: 404 });
  }

  await prisma.holiday.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
