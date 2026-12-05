import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getExecutiveDashboardData } from "@/lib/dashboard";
import { ExecutiveDashboardClient } from "@/components/dashboard/executive-dashboard";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const initialData = await getExecutiveDashboardData({
    actorUserId: user.id,
    actorRole: user.systemRole,
    period: "week",
  });

  if (!initialData) {
    redirect("/login");
  }

  return (
    <ExecutiveDashboardClient
      key={user.id}
      currentUser={{
        name: user.name,
        role: user.systemRole,
        primaryCentreName: user.primaryCentre?.name ?? null,
      }}
      initialData={initialData}
    />
  );
}
