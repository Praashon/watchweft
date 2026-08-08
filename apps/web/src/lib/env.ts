// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";

const WebEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_BASE_URL: z.string().trim().url("must be a valid URL").default("http://127.0.0.1:3000"),
  DATABASE_URL: z
    .string()
    .trim()
    .min(1)
    .refine(
      (value) => value.startsWith("postgresql://") || value.startsWith("postgres://"),
      "must use postgresql:// or postgres://",
    )
    .optional(),
  MAX_ACTIVE_MONITORS_PER_USER: z.coerce.number().int().min(1).max(1000).default(15),
  MIN_MONITOR_INTERVAL_SECONDS: z.coerce.number().int().min(60).max(86400).default(1800),
  MAX_RESPONSE_BYTES: z.coerce.number().int().min(1024).max(10485760).default(2097152),
  MAX_CAPTURE_DURATION_MS: z.coerce.number().int().min(1000).max(120000).default(15000),
});

export type WebEnv = z.infer<typeof WebEnvSchema>;

export function parseWebEnv(source: Record<string, string | undefined> = process.env): WebEnv {
  const result = WebEnvSchema.safeParse({
    NODE_ENV: source.NODE_ENV,
    APP_BASE_URL: source.APP_BASE_URL,
    DATABASE_URL: source.DATABASE_URL === "" ? undefined : source.DATABASE_URL,
    MAX_ACTIVE_MONITORS_PER_USER:
      source.MAX_ACTIVE_MONITORS_PER_USER === "" ? undefined : source.MAX_ACTIVE_MONITORS_PER_USER,
    MIN_MONITOR_INTERVAL_SECONDS:
      source.MIN_MONITOR_INTERVAL_SECONDS === "" ? undefined : source.MIN_MONITOR_INTERVAL_SECONDS,
    MAX_RESPONSE_BYTES: source.MAX_RESPONSE_BYTES === "" ? undefined : source.MAX_RESPONSE_BYTES,
    MAX_CAPTURE_DURATION_MS:
      source.MAX_CAPTURE_DURATION_MS === "" ? undefined : source.MAX_CAPTURE_DURATION_MS,
  });

  if (!result.success) {
    const failedKeys = Array.from(
      new Set(result.error.issues.map((issue) => issue.path.join(".") || "unknown")),
    );
    // Report variable names only so secret values are never printed to logs.
    throw new Error(`Invalid web environment variables: ${failedKeys.join(", ")}`);
  }

  return result.data;
}
