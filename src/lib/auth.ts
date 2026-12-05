import { cookies } from "next/headers";
import type { SystemRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
  signSessionToken,
  verifySessionToken,
  type SessionPayload,
  type SessionRole,
} from "@/lib/session";

export { SESSION_COOKIE_NAME, SESSION_MAX_AGE_SECONDS };
export { buildAuthErrorResponse, isDemoModeAllowed } from "@/lib/auth-helpers";

/**
 * Signs a 7-day JWT session token and sets the HttpOnly session cookie.
 */
export async function createSession(
  userId: string,
  systemRole: SystemRole
): Promise<string> {
  const token = await signSessionToken({
    userId,
    role: systemRole as SessionRole,
  });

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });

  return token;
}

/**
 * Removes the active session cookie.
 */
export async function clearSession(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

/**
 * Verifies the JWT session cookie from the incoming request context.
 */
export async function getSession(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}

/**
 * Loads the currently authenticated active user from PostgreSQL along with
 * roleDefinition, primaryCentre, ledOrgUnits, and team memberships.
 */
export async function getCurrentUser() {
  const session = await getSession();
  if (!session) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: {
      id: true,
      employeeCode: true,
      email: true,
      name: true,
      systemRole: true,
      roleDefinitionId: true,
      roleDefinition: {
        select: {
          id: true,
          code: true,
          name: true,
          basePermission: true,
          departmentOrTrack: true,
          specialization: true,
        },
      },
      specialization: true,
      designation: true,
      isActive: true,
      dailyCapacityHours: true,
      workingDays: true,
      primaryCentreId: true,
      managerId: true,
      primaryCentre: {
        select: {
          id: true,
          code: true,
          name: true,
          type: true,
        },
      },
      ledOrgUnits: {
        select: {
          id: true,
          code: true,
          name: true,
          type: true,
        },
      },
      memberships: {
        select: {
          id: true,
          orgUnitId: true,
          allocationPercent: true,
          isPrimary: true,
          roleInTeam: true,
          orgUnit: {
            select: {
              id: true,
              code: true,
              name: true,
              type: true,
              parentId: true,
            },
          },
        },
        orderBy: [{ isPrimary: "desc" }, { allocationPercent: "desc" }],
      },
    },
  });

  if (!user || !user.isActive) return null;
  return user;
}

export type CurrentUser = NonNullable<
  Awaited<ReturnType<typeof getCurrentUser>>
>;
