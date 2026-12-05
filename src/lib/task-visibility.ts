import type { Prisma, SystemRole } from "@prisma/client";
import { isAcademicHead } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { isManagerAncestor } from "@/lib/task-assignment";

export interface TaskVisibilitySubject {
  creatorId: string;
  assigneeId: string | null;
  assigneeIds?: string[];
  pendingApproverId?: string | null;
}

/**
 * Walks downward along `managerId` reporting lines with cycle protection to
 * collect all direct and indirect report user IDs under `viewerId`.
 */
export function collectSubordinateIds(
  viewerId: string,
  managerByUserId: Map<string, string | null>
): string[] {
  const reportsByManager = new Map<string, string[]>();
  for (const [uid, mgrId] of managerByUserId.entries()) {
    if (!mgrId) continue;
    const list = reportsByManager.get(mgrId) ?? [];
    list.push(uid);
    reportsByManager.set(mgrId, list);
  }

  const visited = new Set<string>();
  const queue: string[] = [viewerId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const reportId of reportsByManager.get(cur) ?? []) {
      if (reportId === viewerId || visited.has(reportId)) continue;
      visited.add(reportId);
      queue.push(reportId);
    }
  }
  return Array.from(visited);
}

/**
 * Pure hierarchical task visibility check:
 * Visible ONLY to:
 * 1. ACADEMIC_HEAD (global top-level root),
 * 2. Task creator (`creatorId === viewerId`),
 * 3. Task assignee(s) (`assigneeId` or `assigneeIds` includes `viewerId`),
 * 4. Designated pending approver (`pendingApproverId === viewerId`), or
 * 5. Upward reporting ancestors along the `managerId` chain above the creator
 *    or any assignee.
 *
 * Lateral peers and lower-tier siblings are strictly excluded unless directly involved.
 */
export function canViewTask(params: {
  viewerId: string;
  viewerRole: SystemRole;
  task: TaskVisibilitySubject;
  managerByUserId: Map<string, string | null>;
}): boolean {
  const { viewerId, viewerRole, task, managerByUserId } = params;

  if (isAcademicHead(viewerRole)) {
    return true;
  }

  if (task.creatorId === viewerId || task.pendingApproverId === viewerId) {
    return true;
  }

  const assigneeList =
    task.assigneeIds && task.assigneeIds.length > 0
      ? task.assigneeIds
      : task.assigneeId
        ? [task.assigneeId]
        : [];

  if (assigneeList.includes(viewerId)) {
    return true;
  }

  const involvedIds = [task.creatorId, ...assigneeList];
  return involvedIds.some((targetId) =>
    isManagerAncestor(viewerId, targetId, managerByUserId)
  );
}

/**
 * Builds the Prisma `where` clause enforcing strict hierarchical task visibility.
 */
export function buildTaskVisibilityWhere(params: {
  viewerId: string;
  viewerRole: SystemRole;
  subordinateIds: string[];
}): Prisma.TaskWhereInput {
  if (isAcademicHead(params.viewerRole)) {
    return {};
  }

  const visibleActorIds = Array.from(
    new Set([params.viewerId, ...params.subordinateIds])
  );

  return {
    OR: [
      { creatorId: { in: visibleActorIds } },
      { assigneeId: { in: visibleActorIds } },
      { assignees: { some: { userId: { in: visibleActorIds } } } },
      { pendingApproverId: params.viewerId },
    ],
  };
}

export async function getManagerMap(): Promise<Map<string, string | null>> {
  const users = await prisma.user.findMany({
    where: { isActive: true },
    select: { id: true, managerId: true },
  });
  return new Map(users.map((u) => [u.id, u.managerId]));
}

export async function getSubordinateUserIds(
  viewerId: string
): Promise<string[]> {
  const managerByUserId = await getManagerMap();
  return collectSubordinateIds(viewerId, managerByUserId);
}

export async function getTaskVisibilityWhereForUser(
  viewerId: string,
  viewerRole: SystemRole
): Promise<Prisma.TaskWhereInput> {
  if (isAcademicHead(viewerRole)) {
    return {};
  }
  const subordinateIds = await getSubordinateUserIds(viewerId);
  return buildTaskVisibilityWhere({
    viewerId,
    viewerRole,
    subordinateIds,
  });
}
