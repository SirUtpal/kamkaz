import { SignJWT, jwtVerify, type JWTPayload } from "jose";

export const SESSION_COOKIE_NAME = "kamkaz_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days

export type SessionRole =
  | "ACADEMIC_HEAD"
  | "DIRECTOR"
  | "HOD"
  | "ACADEMIC_COORDINATOR"
  | "FACULTY"
  | "FACILITY_MANAGER"
  | "SST_MEMBER";

export const VALID_SESSION_ROLES: readonly SessionRole[] = [
  "ACADEMIC_HEAD",
  "DIRECTOR",
  "HOD",
  "ACADEMIC_COORDINATOR",
  "FACULTY",
  "FACILITY_MANAGER",
  "SST_MEMBER",
];

export interface SessionPayload extends JWTPayload {
  userId: string;
  role: SessionRole;
}

const DEV_FALLBACK_SECRET =
  "kamkaz-dev-fallback-secret-do-not-use-in-production";

function getJwtSecretKey(): Uint8Array {
  const configured = process.env.JWT_SECRET?.trim();
  if (!configured && process.env.NODE_ENV === "production") {
    throw new Error(
      "JWT_SECRET environment variable must be configured in production."
    );
  }
  return new TextEncoder().encode(configured || DEV_FALLBACK_SECRET);
}

export async function signSessionToken(payload: {
  userId: string;
  role: SessionRole;
}): Promise<string> {
  return new SignJWT({ userId: payload.userId, role: payload.role })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(getJwtSecretKey());
}

export async function verifySessionToken(
  token: string
): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecretKey(), {
      algorithms: ["HS256"],
    });

    if (
      typeof payload.userId !== "string" ||
      typeof payload.role !== "string"
    ) {
      return null;
    }

    if (!VALID_SESSION_ROLES.includes(payload.role as SessionRole)) {
      return null;
    }

    return payload as SessionPayload;
  } catch {
    return null;
  }
}
