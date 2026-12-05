import { redirect } from "next/navigation";
import { OrgUnitType } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { formatIsoDate, getDefaultWeekRange } from "@/lib/capacity";
import { prisma } from "@/lib/prisma";
import { getAccessibleUserIds } from "@/lib/rbac";
import {
  LeavesWorkspaceClient,
  type SerializedHoliday,
  type SerializedLeave,
} from "@/components/leaves/leaves-workspace";

export const dynamic = "force-dynamic";

export default async function LeavesPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const accessibleUserIds = await getAccessibleUserIds(user.id);
  const { startDate } = getDefaultWeekRange();

  const [leavesRaw, holidaysRaw, centres] = await Promise.all([
    prisma.leave.findMany({
      where: { userId: { in: accessibleUserIds } },
      include: {
        user: {
          select: {
            id: true,
            employeeCode: true,
            name: true,
            systemRole: true,
            designation: true,
            primaryCentre: { select: { name: true } },
          },
        },
        approvedBy: {
          select: { id: true, name: true, employeeCode: true },
        },
      },
      orderBy: [{ status: "asc" }, { startDate: "desc" }, { createdAt: "desc" }],
    }),
    prisma.holiday.findMany({
      include: {
        orgUnit: { select: { id: true, code: true, name: true } },
      },
      orderBy: [{ date: "asc" }, { name: "asc" }],
    }),
    prisma.orgUnit.findMany({
      where: { type: OrgUnitType.CENTRE },
      select: { id: true, code: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const initialLeaves: SerializedLeave[] = leavesRaw.map((l) => ({
    id: l.id,
    userId: l.userId,
    type: l.type,
    startDate: formatIsoDate(l.startDate),
    endDate: formatIsoDate(l.endDate),
    hoursPerDay: l.hoursPerDay,
    reason: l.reason,
    status: l.status,
    user: l.user,
    approvedBy: l.approvedBy,
  }));

  const initialHolidays: SerializedHoliday[] = holidaysRaw.map((h) => ({
    id: h.id,
    name: h.name,
    date: formatIsoDate(h.date),
    isOptional: h.isOptional,
    orgUnitId: h.orgUnitId,
    orgUnit: h.orgUnit,
  }));

  return (
    <LeavesWorkspaceClient
      key={user.id}
      currentUserId={user.id}
      currentUserRole={user.systemRole}
      defaultLeaveDate={formatIsoDate(startDate)}
      initialLeaves={initialLeaves}
      initialHolidays={initialHolidays}
      centres={centres}
    />
  );
}
