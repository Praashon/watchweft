// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";

function emptyToUndefined(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

const WorkerEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z
    .string()
    .trim()
    .min(1)
    .refine(
      (value) => value.startsWith("postgresql://") || value.startsWith("postgres://"),
      "must use postgresql:// or postgres://",
    ),
  WORKER_HEALTH_HOST: z.string().trim().min(1).default("127.0.0.1"),
  WORKER_HEALTH_PORT: z.coerce.number().int().min(0).max(65535).default(4010),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(4),
  SCHEDULER_POLL_INTERVAL_MS: z.coerce.number().int().min(1000).max(300000).default(15000),
  HOST_MIN_SPACING_MS: z.coerce.number().int().min(250).max(60000).default(2000),
  HOST_MAX_CONCURRENT: z.coerce.number().int().min(1).max(16).default(2),
  MAX_RESPONSE_BYTES: z.coerce.number().int().min(1024).max(10485760).default(2097152),
  MAX_CAPTURE_DURATION_MS: z.coerce.number().int().min(1000).max(120000).default(15000),
  SNAPSHOT_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(90),
  ENCRYPTION_MASTER_KEY: z.string().trim().optional(),
  ENCRYPTION_KEY_VERSION: z.string().trim().min(1).default("v1"),
  ENCRYPTION_PREVIOUS_KEYS: z.string().trim().optional(),
  WORKER_SIGNING_SECRET: z.string().trim().optional(),
  BROWSER_WORKER_URL: z.string().trim().optional(),
  CAPTURE_EGRESS_PROXY_URL: z.string().trim().optional(),
  VAPID_PUBLIC_KEY: z.string().trim().optional(),
  VAPID_PRIVATE_KEY: z.string().trim().optional(),
  VAPID_SUBJECT: z.string().trim().optional(),
  RESEND_API_KEY: z.string().trim().optional(),
  EMAIL_FROM: z.string().trim().optional(),
  SMTP_HOST: z.string().trim().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  SMTP_USER: z.string().trim().optional(),
  SMTP_PASS: z.string().trim().optional(),
  GITHUB_APP_TOKEN: z.string().trim().optional(),
});

export type WorkerEnv = z.infer<typeof WorkerEnvSchema>;

export function parseWorkerEnv(
  source: Record<string, string | undefined> = process.env,
): WorkerEnv {
  const result = WorkerEnvSchema.safeParse({
    NODE_ENV: emptyToUndefined(source.NODE_ENV),
    DATABASE_URL: emptyToUndefined(source.DATABASE_URL),
    WORKER_HEALTH_HOST: emptyToUndefined(source.WORKER_HEALTH_HOST),
    WORKER_HEALTH_PORT: emptyToUndefined(source.WORKER_HEALTH_PORT),
    WORKER_CONCURRENCY: emptyToUndefined(source.WORKER_CONCURRENCY),
    SCHEDULER_POLL_INTERVAL_MS: emptyToUndefined(source.SCHEDULER_POLL_INTERVAL_MS),
    HOST_MIN_SPACING_MS: emptyToUndefined(source.HOST_MIN_SPACING_MS),
    HOST_MAX_CONCURRENT: emptyToUndefined(source.HOST_MAX_CONCURRENT),
    MAX_RESPONSE_BYTES: emptyToUndefined(source.MAX_RESPONSE_BYTES),
    MAX_CAPTURE_DURATION_MS: emptyToUndefined(source.MAX_CAPTURE_DURATION_MS),
    SNAPSHOT_RETENTION_DAYS: emptyToUndefined(source.SNAPSHOT_RETENTION_DAYS),
    ENCRYPTION_MASTER_KEY: emptyToUndefined(source.ENCRYPTION_MASTER_KEY),
    ENCRYPTION_KEY_VERSION: emptyToUndefined(source.ENCRYPTION_KEY_VERSION),
    ENCRYPTION_PREVIOUS_KEYS: emptyToUndefined(source.ENCRYPTION_PREVIOUS_KEYS),
    WORKER_SIGNING_SECRET: emptyToUndefined(source.WORKER_SIGNING_SECRET),
    BROWSER_WORKER_URL: emptyToUndefined(source.BROWSER_WORKER_URL),
    CAPTURE_EGRESS_PROXY_URL: emptyToUndefined(source.CAPTURE_EGRESS_PROXY_URL),
    VAPID_PUBLIC_KEY: emptyToUndefined(source.VAPID_PUBLIC_KEY),
    VAPID_PRIVATE_KEY: emptyToUndefined(source.VAPID_PRIVATE_KEY),
    VAPID_SUBJECT: emptyToUndefined(source.VAPID_SUBJECT),
    RESEND_API_KEY: emptyToUndefined(source.RESEND_API_KEY),
    EMAIL_FROM: emptyToUndefined(source.EMAIL_FROM),
    SMTP_HOST: emptyToUndefined(source.SMTP_HOST),
    SMTP_PORT: emptyToUndefined(source.SMTP_PORT),
    SMTP_USER: emptyToUndefined(source.SMTP_USER),
    SMTP_PASS: emptyToUndefined(source.SMTP_PASS),
    GITHUB_APP_TOKEN: emptyToUndefined(source.GITHUB_APP_TOKEN),
  });

  if (!result.success) {
    const failedKeys = Array.from(
      new Set(result.error.issues.map((issue) => issue.path.join(".") || "unknown")),
    );
    // Report variable names only so secret values are never printed to logs.
    throw new Error(`Invalid worker environment variables: ${failedKeys.join(", ")}`);
  }

  return result.data;
}
