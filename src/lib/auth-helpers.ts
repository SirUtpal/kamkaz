export interface AuthErrorResult {
  status: number;
  body: {
    error: string;
    code:
      | "JWT_SECRET_MISSING"
      | "SCHEMA_NOT_READY"
      | "DATABASE_UNAVAILABLE"
      | "AUTH_INTERNAL_ERROR";
  };
}

/**
 * Evaluates whether demo login & role switching are enabled on the server.
 * Always allowed outside production unless explicitly set to "false";
 * allowed in production whenever NEXT_PUBLIC_DEMO_MODE is "true".
 */
export function isDemoModeAllowed(
  demoEnv: string | undefined = process.env.NEXT_PUBLIC_DEMO_MODE,
  nodeEnv: string | undefined = process.env.NODE_ENV
): boolean {
  const normalized = demoEnv?.trim().toLowerCase();
  if (normalized === "false") return false;
  if (normalized === "true") return true;
  return nodeEnv !== "production";
}

/**
 * Redacts connection URLs or credentials before returning error diagnostics.
 */
export function sanitizeAuthDiagnostic(rawMessage: string): string {
  return rawMessage
    .replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, "[redacted-database-url]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);
}

/**
 * Maps JWT/Prisma/database failures in auth endpoints to actionable JSON errors.
 */
export function buildAuthErrorResponse(
  error: unknown,
  fallbackMessage: string
): AuthErrorResult {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";
  const errorName = error instanceof Error ? error.name : "";
  const prismaCode =
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as { code?: unknown }).code === "string"
      ? (error as { code: string }).code
      : "";

  if (/JWT_SECRET/i.test(message)) {
    return {
      status: 500,
      body: {
        error:
          "Server configuration error: JWT_SECRET environment variable must be configured in production.",
        code: "JWT_SECRET_MISSING",
      },
    };
  }

  if (
    prismaCode === "P2021" ||
    prismaCode === "P2022" ||
    /does not exist in the current database|relation .* does not exist/i.test(
      message
    )
  ) {
    return {
      status: 503,
      body: {
        error:
          "Database schema is not initialized (missing tables). Run npx prisma migrate deploy and npx prisma db seed against DATABASE_URL.",
        code: "SCHEMA_NOT_READY",
      },
    };
  }

  if (
    errorName === "PrismaClientInitializationError" ||
    prismaCode.startsWith("P10") ||
    /Can't reach database server|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|Error validating datasource|Environment variable not found: DATABASE_URL|password authentication failed/i.test(
      message
    )
  ) {
    return {
      status: 503,
      body: {
        error:
          "Database connection failed. Verify DATABASE_URL is configured and PostgreSQL is reachable.",
        code: "DATABASE_UNAVAILABLE",
      },
    };
  }

  const sanitized = sanitizeAuthDiagnostic(message);
  return {
    status: 500,
    body: {
      error: sanitized ? `${fallbackMessage}: ${sanitized}` : fallbackMessage,
      code: "AUTH_INTERNAL_ERROR",
    },
  };
}
