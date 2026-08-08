// SPDX-License-Identifier: Apache-2.0
import {
  computeCaptureContentHash,
  NormalizedCaptureSchema,
  normalizeText,
  type CaptureContext,
  type NormalizedCapture,
  type TrackerAdapter,
} from "@watchweft/core";
import { safeFetch, SsrfTransportError } from "@watchweft/security";
import { z } from "zod";
import { CaptureFailureError } from "../errors.js";
import type { AppStoreTransportOverrides } from "./apple-adapter.js";

export const FDroidConfigSchema = z.object({});
export type FDroidConfig = z.infer<typeof FDroidConfigSchema>;

const FDroidPackageApiSchema = z.object({
  packageName: z.string(),
  suggestedVersionCode: z.number().int().optional(),
  packages: z
    .array(
      z.object({
        versionName: z.string(),
        versionCode: z.number().int(),
      }),
    )
    .default([]),
});

const PACKAGE_ID_RE = /^[a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z0-9_]+)+$/;

export function extractFDroidPackageId(input: string): string | null {
  const trimmed = input.trim();
  if (PACKAGE_ID_RE.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname.toLowerCase() !== "f-droid.org") {
      return null;
    }
    const match = parsed.pathname.match(/\/packages\/([^/]+)/);
    if (match?.[1] && PACKAGE_ID_RE.test(match[1])) {
      return match[1];
    }
    return null;
  } catch {
    return null;
  }
}

export class FDroidAdapter implements TrackerAdapter<FDroidConfig> {
  readonly sourceType = "APP_FDROID" as const;
  private readonly overrides: AppStoreTransportOverrides;

  constructor(overrides: AppStoreTransportOverrides = {}) {
    this.overrides = overrides;
  }

  validateConfig(config: unknown): FDroidConfig {
    return FDroidConfigSchema.parse(config ?? {});
  }

  async validateTarget(input: string): Promise<URL> {
    const packageId = extractFDroidPackageId(input);
    if (!packageId) {
      throw new CaptureFailureError({
        code: "SSRF_BLOCKED",
        message:
          "Enter a reverse-domain package ID (e.g. org.mozilla.fennec_fdroid) or f-droid.org package URL",
        retryable: false,
      });
    }
    return new URL(`https://f-droid.org/packages/${packageId}/`);
  }

  async capture(context: CaptureContext): Promise<NormalizedCapture> {
    this.validateConfig(context.config);
    const packageId = extractFDroidPackageId(context.target.toString());
    if (!packageId) {
      throw new CaptureFailureError({
        code: "PARSE_UNSUPPORTED",
        message: "Target is not a valid F-Droid package",
        retryable: false,
      });
    }

    const baseUrl = (this.overrides.apiBaseUrl ?? "https://f-droid.org").replace(/\/$/, "");
    const endpoint = `${baseUrl}/api/v1/packages/${encodeURIComponent(packageId)}`;
    const allowedPorts = this.overrides.allowLoopbackForTests
      ? [80, 443, new URL(baseUrl).port ? Number(new URL(baseUrl).port) : 80]
      : undefined;

    const res = await safeFetch(endpoint, {
      method: "GET",
      allowedMimeTypes: ["application/json"],
      maxResponseBytes: this.overrides.maxResponseBytes ?? 512 * 1024,
      maxDurationMs: this.overrides.maxDurationMs ?? 10000,
      allowedPorts,
      dnsResolver: this.overrides.dnsResolver,
      allowLoopbackForTests: this.overrides.allowLoopbackForTests,
      signal: context.signal,
    }).catch((error: unknown) => {
      if (error instanceof SsrfTransportError) {
        throw new CaptureFailureError({
          code:
            error.code === "REQUEST_TIMEOUT" || error.code === "NETWORK_ERROR"
              ? "TRANSPORT_ERROR"
              : "SSRF_BLOCKED",
          message: error.message,
          retryable: error.code === "REQUEST_TIMEOUT" || error.code === "NETWORK_ERROR",
        });
      }
      throw error;
    });

    if (res.status === 404) {
      throw new CaptureFailureError({
        code: "NOT_FOUND",
        message: `Package "${packageId}" is unavailable or archived in the F-Droid index`,
        retryable: false,
        httpStatus: 404,
      });
    }
    if (res.status >= 400) {
      throw new CaptureFailureError({
        code: res.status >= 500 ? "UPSTREAM_SERVER_ERROR" : "TRANSPORT_ERROR",
        message: `F-Droid API returned HTTP ${res.status}`,
        retryable: res.status >= 500,
        httpStatus: res.status,
      });
    }

    const pkg = FDroidPackageApiSchema.parse(JSON.parse(res.bodyText));
    const latestBuild = pkg.packages[0] ?? null;
    const versionCode = pkg.suggestedVersionCode ?? latestBuild?.versionCode ?? null;
    const versionName = latestBuild?.versionName ?? null;

    const lines = [
      `F-Droid Package: ${pkg.packageName}`,
      ...(versionName ? [`Version: ${versionName}`] : []),
      ...(versionCode !== null ? [`Version code: ${versionCode}`] : []),
    ];

    const contentText = normalizeText(lines.join("\n"));
    const structuredData: Record<string, unknown> = {
      httpStatus: res.status,
      packageName: pkg.packageName,
      version: versionName,
      versionCode,
    };

    return NormalizedCaptureSchema.parse({
      sourceType: "APP_FDROID",
      capturedAt: new Date().toISOString(),
      contentText,
      structuredData,
      numericObservation:
        versionCode !== null ? { value: String(versionCode), semanticType: "version" } : null,
      contentHash: computeCaptureContentHash({ contentText, structuredData }),
      sourceRevision: versionCode !== null ? String(versionCode) : null,
      warnings: [],
    });
  }
}
