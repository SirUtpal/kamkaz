import { NextResponse } from "next/server";
import { SystemRole } from "@prisma/client";
import { z } from "zod";
import { isAcademicHead, isContributorOnlyRole } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { getAccessibleUserIds, requireAuth } from "@/lib/rbac";

const patchAlertSchema = z
  .object({
    isRead: z.boolean().optional(),
    isResolved: z.boolean().optional(),
  })
  .refine(
    (data) => data.isRead !== undefined || data.isResolved !== undefined,
    { message: "Either isRead or isResolved is required" }
  );

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = patchAlertSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid alert update" },
      { status: 400 }
    );
  }

  const existing = await prisma.alert.findUnique({
    where: { id },
    select: { id: true, targetUserId: true, affectedUserId: true },
  });

  if (!existing) {
    return NextResponse.json({ error: "Alert not found" }, { status: 404 });
  }

  const accessibleUserIds = isContributorOnlyRole(auth.user.systemRole)
    ? [auth.user.id]
    : await getAccessibleUserIds(auth.user.id);

  const inScope =
    isAcademicHead(auth.user.systemRole) ||
    existing.targetUserId === auth.user.id ||
    (existing.affectedUserId !== null &&
      accessibleUserIds.includes(existing.affectedUserId));

  // Avoid unused import warning for SystemRole if only helper used:
  void SystemRole;

  if (!inScope) {
    return NextResponse.json(
      { error: "Forbidden: alert is outside your scope" },
      { status: 403 }
    );
  }

  const updateData: {
    isRead?: boolean;
    isResolved?: boolean;
    resolvedAt?: Date | null;
  } = {};

  if (parsed.data.isRead !== undefined) {
    updateData.isRead = parsed.data.isRead;
  }

  if (parsed.data.isResolved !== undefined) {
    updateData.isResolved = parsed.data.isResolved;
    updateData.resolvedAt = parsed.data.isResolved ? new Date() : null;
    if (parsed.data.isResolved) {
      updateData.isRead = true;
    }
  }

  const alert = await prisma.alert.update({
    where: { id },
    data: updateData,
    include: {
      targetUser: {
        select: { id: true, employeeCode: true, name: true, systemRole: true },
      },
      affectedUser: {
        select: { id: true, employeeCode: true, name: true, systemRole: true },
      },
      task: {
        select: { id: true, code: true, title: true, status: true, dueDate: true },
      },
    },
  });

  return NextResponse.json({ alert });
}
