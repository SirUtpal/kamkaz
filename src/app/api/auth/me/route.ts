import { NextResponse } from "next/server";
import {
  getAccessibleOrgUnitIds,
  getAccessibleUserIds,
  getPermissionsForRole,
  requireAuth,
} from "@/lib/rbac";

export async function GET() {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const [accessibleOrgUnitIds, accessibleUserIds] = await Promise.all([
    getAccessibleOrgUnitIds(auth.user.id),
    getAccessibleUserIds(auth.user.id),
  ]);

  return NextResponse.json({
    user: auth.user,
    permissions: getPermissionsForRole(auth.user.systemRole),
    accessibleOrgUnitCount: accessibleOrgUnitIds.length,
    accessibleUserCount: accessibleUserIds.length,
  });
}
