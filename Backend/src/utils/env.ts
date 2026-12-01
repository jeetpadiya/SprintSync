import "dotenv/config";

const REQUIRED_BACKEND_ENV_VARS = [
  "PORT",
  "DATABASE_URL",
  "APP_URL",
  "JWT_SECRET",
  "TURNSTILE_SECRET_KEY",
  "GEMINI_API_KEY",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_REDIRECT_URI",
  "GITHUB_APP_ID",
  "GITHUB_APP_SLUG",
  "GITHUB_CLIENT_ID",
  "GITHUB_CLIENT_SECRET",
  "GITHUB_PRIVATE_KEY",
  "GITHUB_WEBHOOK_SECRET",
  "RESEND_API_KEY",
] as const;

/**
 * Reads a required environment variable strictly without fallback defaults.
 * Throws immediately if the variable is missing or blank.
 */
export function requireEnv(name: string): string {
  const raw = process.env[name];
  if (typeof raw !== "string" || raw.trim().length === 0) {
    throw new Error(
      `FATAL: Required environment variable "${name}" is missing or empty.`
    );
  }
  return raw.trim();
}

/**
 * Checks whether an environment variable is set to a non-empty string.
 */
export function hasEnv(name: string): boolean {
  const raw = process.env[name];
  return typeof raw === "string" && raw.trim().length > 0;
}

/**
 * Validates that every required backend environment variable is configured before serving traffic.
 */
export function validateBackendEnv(): void {
  const missing = REQUIRED_BACKEND_ENV_VARS.filter((name) => !hasEnv(name));
  if (missing.length > 0) {
    throw new Error(
      `FATAL: Missing required environment variables in Backend/.env: ${missing.join(", ")}`
    );
  }
}
