// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";

function emptyToUndefined(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

const Base64Key32Schema = z
  .string()
  .trim()
  .refine((value) => {
    try {
      const decoded = Buffer.from(value, "base64");
      return decoded.length === 32 && decoded.toString("base64") === value;
    } catch {
      return false;
    }
  }, "must be a base64-encoded 32-byte key");

export const PlatformEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_BASE_URL: z.string().trim().url("must be a valid HTTP/HTTPS URL"),
  DATABASE_URL: z
    .string()
    .trim()
    .min(1)
    .refine(
      (value) => value.startsWith("postgresql://") || value.startsWith("postgres://"),
      "must use postgresql:// or postgres://",
    ),
  WORKER_HEALTH_HOST: z.string().trim().min(1).default("127.0.0.1"),
  WORKER_HEALTH_PORT: z.coerce.number().int().min(1).max(65535).default(4010),
  ENCRYPTION_MASTER_KEY: Base64Key32Schema.optional(),
  MAX_ACTIVE_MONITORS_PER_USER: z.coerce.number().int().min(1).max(1000).default(15),
  MIN_MONITOR_INTERVAL_SECONDS: z.coerce.number().int().min(60).max(86400).default(1800),
  MAX_RESPONSE_BYTES: z.coerce.number().int().min(1024).max(10485760).default(2097152),
  MAX_CAPTURE_DURATION_MS: z.coerce.number().int().min(1000).max(120000).default(15000),
  SNAPSHOT_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(90),
});

export type PlatformEnv = z.infer<typeof PlatformEnvSchema>;

export interface EnvValidationResult {
  ok: boolean;
  invalidKeys: string[];
  env?: PlatformEnv;
}

export function validatePlatformEnv(
  source: Record<string, string | undefined> = process.env,
): EnvValidationResult {
  const normalizedInput = {
    NODE_ENV: emptyToUndefined(source.NODE_ENV),
    APP_BASE_URL: emptyToUndefined(source.APP_BASE_URL),
    DATABASE_URL: emptyToUndefined(source.DATABASE_URL),
    WORKER_HEALTH_HOST: emptyToUndefined(source.WORKER_HEALTH_HOST),
    WORKER_HEALTH_PORT: emptyToUndefined(source.WORKER_HEALTH_PORT),
    ENCRYPTION_MASTER_KEY: emptyToUndefined(source.ENCRYPTION_MASTER_KEY),
    MAX_ACTIVE_MONITORS_PER_USER: emptyToUndefined(source.MAX_ACTIVE_MONITORS_PER_USER),
    MIN_MONITOR_INTERVAL_SECONDS: emptyToUndefined(source.MIN_MONITOR_INTERVAL_SECONDS),
    MAX_RESPONSE_BYTES: emptyToUndefined(source.MAX_RESPONSE_BYTES),
    MAX_CAPTURE_DURATION_MS: emptyToUndefined(source.MAX_CAPTURE_DURATION_MS),
    SNAPSHOT_RETENTION_DAYS: emptyToUndefined(source.SNAPSHOT_RETENTION_DAYS),
  };

  const parsed = PlatformEnvSchema.safeParse(normalizedInput);
  if (!parsed.success) {
    const invalidKeys = Array.from(
      new Set(parsed.error.issues.map((issue) => issue.path.join(".") || "unknown")),
    );
    return {
      ok: false,
      invalidKeys,
    };
  }

  return {
    ok: true,
    invalidKeys: [],
    env: parsed.data,
  };
}
