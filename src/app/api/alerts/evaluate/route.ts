import { NextResponse } from "next/server";
import { SystemRole } from "@prisma/client";
import { evaluateAlerts } from "@/lib/alerts";
import { requireAuth } from "@/lib/rbac";

export async function POST() {
  const auth = await requireAuth([
    SystemRole.ACADEMIC_HEAD,
    SystemRole.DIRECTOR,
    SystemRole.HOD,
  ]);
  if (auth.error) return auth.error;

  const result = await evaluateAlerts();
  return NextResponse.json({
    ok: true,
    ...result,
  });
}
