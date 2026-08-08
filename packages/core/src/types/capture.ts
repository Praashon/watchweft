// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";

export const SourceTypeSchema = z.enum([
  "WEB_STATIC",
  "WEB_PLAYWRIGHT",
  "APP_APPLE_STORE",
  "APP_FDROID",
  "APP_GOOGLE_PLAY_EXPERIMENTAL",
  "GITHUB_PROFILE",
  "GITHUB_REPOSITORY",
]);

export type SourceType = z.infer<typeof SourceTypeSchema>;

export const NumericObservationSchema = z.object({
  value: z
    .string()
    .trim()
    .regex(/^-?\d+(?:\.\d+)?$/, "numeric observation value must be a decimal string"),
  currencyCode: z
    .string()
    .trim()
    .regex(/^[A-Z]{3}$/)
    .optional(),
  semanticType: z.enum(["price", "count", "version", "other"]),
});

export type NumericObservation = z.infer<typeof NumericObservationSchema>;

export const NormalizedCaptureSchema = z.object({
  sourceType: SourceTypeSchema,
  capturedAt: z.string().datetime({ offset: true }),
  contentText: z.string(),
  structuredData: z.record(z.string(), z.unknown()),
  numericObservation: NumericObservationSchema.nullable().optional(),
  contentHash: z
    .string()
    .regex(/^[a-f0-9]{64}$/, "contentHash must be a lowercase SHA-256 hex digest"),
  sourceRevision: z.string().nullable().optional(),
  notModified: z.boolean().optional(),
  warnings: z.array(z.string()),
});

export type NormalizedCapture = z.infer<typeof NormalizedCaptureSchema>;

export interface CaptureContext {
  monitorId: string;
  target: URL;
  config: unknown;
  previousCursor?: string | null;
  previousEtag?: string | null;
  previousContentHash?: string | null;
  signal: AbortSignal;
}

export interface TrackerAdapter<TConfig = unknown> {
  readonly sourceType: SourceType;
  validateTarget(input: string): Promise<URL>;
  capture(context: CaptureContext): Promise<NormalizedCapture>;
  validateConfig(config: unknown): TConfig;
}
