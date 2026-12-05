import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import {
  addUtcDays,
  formatIsoDate,
  getDefaultWeekRange,
} from "@/lib/capacity";
import { hasPermission } from "@/lib/rbac";
import { generateScopedReportDatasets } from "@/lib/reports";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ReportsWorkspaceClient } from "@/components/reports/reports-workspace";

export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  if (!hasPermission(user.systemRole, "reports:view")) {
    return (
      <div className="max-w-lg mx-auto mt-12">
        <Card className="border-slate-200 shadow-xs">
          <CardHeader>
            <div className="flex items-center gap-2 text-amber-700">
              <ShieldAlert className="h-5 w-5" />
              <CardTitle className="text-base font-semibold">
                Access Restricted
              </CardTitle>
            </div>
            <CardDescription className="text-xs">
              Executive Reports &amp; Exports are available to Academic Heads and
              Directors only. Your current role ({user.systemRole}) does not include
              reports access.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/">
              <Button variant="outline" size="sm" className="text-xs">
                Return to Dashboard
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const week = getDefaultWeekRange();
  const nextWeek = {
    startDate: addUtcDays(week.startDate, 7),
    endDate: addUtcDays(week.endDate, 7),
  };
  const now = new Date();
  const monthStart = new Date(
    Date.UTC(now.getFullYear(), now.getMonth(), 1)
  );
  const monthEnd = new Date(
    Date.UTC(now.getFullYear(), now.getMonth() + 1, 0)
  );

  const reportData = await generateScopedReportDatasets({
    actorUserId: user.id,
    actorRole: user.systemRole,
    rangeStart: week.startDate,
    rangeEnd: week.endDate,
  });

  return (
    <ReportsWorkspaceClient
      key={user.id}
      initialRange={
        reportData?.range ?? {
          startDate: formatIsoDate(week.startDate),
          endDate: formatIsoDate(week.endDate),
        }
      }
      defaultWeekRange={{
        startDate: formatIsoDate(week.startDate),
        endDate: formatIsoDate(week.endDate),
      }}
      nextWeekRange={{
        startDate: formatIsoDate(nextWeek.startDate),
        endDate: formatIsoDate(nextWeek.endDate),
      }}
      currentMonthRange={{
        startDate: formatIsoDate(monthStart),
        endDate: formatIsoDate(monthEnd),
      }}
      orgUnits={reportData?.orgUnits ?? []}
      initialDatasets={
        reportData?.datasets ?? {
          utilization: [],
          workload: [],
          timesheets: [],
          "at-risk": [],
        }
      }
    />
  );
}
