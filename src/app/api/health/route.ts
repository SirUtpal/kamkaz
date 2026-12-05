import { NextResponse } from "next/server";
import { LeaveStatus, OrgUnitType, TaskStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;

    const today = new Date();
    const todayUtc = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())
    );

    let counts: Record<string, number> | null = null;
    let schemaReady = true;

    try {
      const [
        users,
        orgUnits,
        centres,
        departments,
        teamsAndSubTeams,
        teamMemberships,
        skills,
        holidays,
        leaves,
        approvedLeaves,
        tasks,
        overdueTasks,
        timesheets,
        alerts,
        openAlerts,
        membershipGroups,
      ] = await Promise.all([
        prisma.user.count(),
        prisma.orgUnit.count(),
        prisma.orgUnit.count({ where: { type: OrgUnitType.CENTRE } }),
        prisma.orgUnit.count({ where: { type: OrgUnitType.DEPARTMENT } }),
        prisma.orgUnit.count({
          where: {
            type: {
              in: [
                OrgUnitType.TEAM,
                OrgUnitType.SUB_TEAM,
                OrgUnitType.VERTICAL,
                OrgUnitType.SUB_VERTICAL,
              ],
            },
          },
        }),
        prisma.teamMembership.count(),
        prisma.skill.count(),
        prisma.holiday.count(),
        prisma.leave.count(),
        prisma.leave.count({ where: { status: LeaveStatus.APPROVED } }),
        prisma.task.count(),
        prisma.task.count({
          where: {
            dueDate: { lt: todayUtc },
            status: { notIn: [TaskStatus.COMPLETED, TaskStatus.CANCELLED] },
          },
        }),
        prisma.timesheet.count(),
        prisma.alert.count(),
        prisma.alert.count({ where: { isResolved: false } }),
        prisma.teamMembership.groupBy({
          by: ["userId"],
          _count: { orgUnitId: true },
        }),
      ]);

      const matrixEmployees = membershipGroups.filter(
        (group) => group._count.orgUnitId > 1
      ).length;

      counts = {
        users,
        orgUnits,
        centres,
        departments,
        teamsAndSubTeams,
        teamMemberships,
        matrixEmployees,
        skills,
        holidays,
        leaves,
        approvedLeaves,
        tasks,
        overdueTasks,
        timesheets,
        alerts,
        openAlerts,
      };
    } catch {
      schemaReady = false;
    }

    return NextResponse.json({
      app: "KamKaz",
      status: "ok",
      database: "connected",
      schemaReady,
      timestamp: new Date().toISOString(),
      counts,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown database error";
    return NextResponse.json(
      {
        status: "error",
        database: "disconnected",
        timestamp: new Date().toISOString(),
        error: message,
      },
      { status: 503 }
    );
  }
}
