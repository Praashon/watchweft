// SPDX-License-Identifier: Apache-2.0
import {
  computeCaptureContentHash,
  NormalizedCaptureSchema,
  normalizeText,
  type CaptureContext,
  type NormalizedCapture,
  type TrackerAdapter,
} from "@watchweft/core";
import { safeFetch, SsrfTransportError, type DnsResolver } from "@watchweft/security";
import { z } from "zod";
import { CaptureFailureError } from "../errors.js";

export const AppleAppStoreConfigSchema = z.object({
  country: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z]{2}$/)
    .default("us"),
});

export type AppleAppStoreConfig = z.infer<typeof AppleAppStoreConfigSchema>;

const ItunesLookupResponseSchema = z.object({
  resultCount: z.number().int().min(0),
  results: z.array(
    z.object({
      trackId: z.number().int(),
      trackName: z.string().optional(),
      bundleId: z.string().optional(),
      version: z.string().optional(),
      currentVersionReleaseDate: z.string().optional(),
      releaseNotes: z.string().optional(),
      averageUserRating: z.number().optional(),
      price: z.number().optional(),
      currency: z.string().optional(),
    }),
  ),
});

export interface AppStoreTransportOverrides {
  apiBaseUrl?: string;
  maxResponseBytes?: number;
  maxDurationMs?: number;
  dnsResolver?: DnsResolver;
  allowLoopbackForTests?: boolean;
}

export function extractAppleAppTarget(
  input: string,
  defaultCountry = "us",
): { appId: string; country: string } | null {
  const trimmed = input.trim();
  const bareMatch = trimmed.match(/^(?:id)?(\d{5,15})$/i);
  if (bareMatch?.[1]) {
    return { appId: bareMatch[1], country: defaultCountry.toLowerCase() };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname.toLowerCase() !== "apps.apple.com") {
      return null;
    }
    const idMatch = parsed.pathname.match(/\/id(\d{5,15})(?:\/|$)/i);
    if (!idMatch?.[1]) {
      return null;
    }
    const segs = parsed.pathname.split("/").filter(Boolean);
    const countrySeg =
      segs[0] && /^[a-z]{2}$/i.test(segs[0]) ? segs[0].toLowerCase() : defaultCountry;
    return { appId: idMatch[1], country: countrySeg };
  } catch {
    return null;
  }
}

export class AppleAppStoreAdapter implements TrackerAdapter<AppleAppStoreConfig> {
  readonly sourceType = "APP_APPLE_STORE" as const;
  private readonly overrides: AppStoreTransportOverrides;

  constructor(overrides: AppStoreTransportOverrides = {}) {
    this.overrides = overrides;
  }

  validateConfig(config: unknown): AppleAppStoreConfig {
    return AppleAppStoreConfigSchema.parse(config ?? {});
  }

  async validateTarget(input: string): Promise<URL> {
    const target = extractAppleAppTarget(input);
    if (!target) {
      throw new CaptureFailureError({
        code: "SSRF_BLOCKED",
        message: "Enter an Apple App Store URL (apps.apple.com/.../id...) or numeric App ID",
        retryable: false,
      });
    }
    return new URL(`https://apps.apple.com/${target.country}/app/id${target.appId}`);
  }

  async capture(context: CaptureContext): Promise<NormalizedCapture> {
    const config = this.validateConfig(context.config);
    const target = extractAppleAppTarget(context.target.toString(), config.country);
    if (!target) {
      throw new CaptureFailureError({
        code: "PARSE_UNSUPPORTED",
        message: "Target is not a valid Apple App Store listing",
        retryable: false,
      });
    }

    const baseUrl = (this.overrides.apiBaseUrl ?? "https://itunes.apple.com").replace(/\/$/, "");
    const lookupUrl = `${baseUrl}/lookup?id=${encodeURIComponent(target.appId)}&country=${encodeURIComponent(target.country)}`;
    const allowedPorts = this.overrides.allowLoopbackForTests
      ? [80, 443, new URL(baseUrl).port ? Number(new URL(baseUrl).port) : 80]
      : undefined;

    const res = await safeFetch(lookupUrl, {
      method: "GET",
      allowedMimeTypes: ["application/json", "text/javascript"],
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

    if (res.status >= 500) {
      throw new CaptureFailureError({
        code: "UPSTREAM_SERVER_ERROR",
        message: `Apple App Store Lookup API returned HTTP ${res.status}`,
        retryable: true,
        httpStatus: res.status,
      });
    }
    if (res.status >= 400) {
      throw new CaptureFailureError({
        code: "NOT_FOUND",
        message: `Apple App Store Lookup API returned HTTP ${res.status}`,
        retryable: false,
        httpStatus: res.status,
      });
    }

    const parsed = ItunesLookupResponseSchema.parse(JSON.parse(res.bodyText));
    const app = parsed.results[0];
    if (!app) {
      throw new CaptureFailureError({
        code: "NOT_FOUND",
        message: `App ID ${target.appId} was not found in storefront "${target.country}"`,
        retryable: false,
        httpStatus: 200,
      });
    }

    const lines = [
      `App: ${app.trackName ?? `id${app.trackId}`}`,
      `Storefront: ${target.country.toUpperCase()}`,
      ...(app.version ? [`Version: ${app.version}`] : []),
      ...(app.currentVersionReleaseDate ? [`Released: ${app.currentVersionReleaseDate}`] : []),
      ...(typeof app.price === "number" && app.currency
        ? [`Price: ${app.currency.toUpperCase()} ${app.price.toFixed(2)}`]
        : []),
      ...(typeof app.averageUserRating === "number"
        ? [`Rating: ${app.averageUserRating.toFixed(2)}`]
        : []),
      ...(app.releaseNotes ? [`Release notes: ${app.releaseNotes}`] : []),
    ];

    const contentText = normalizeText(lines.join("\n"));
    const structuredData: Record<string, unknown> = {
      httpStatus: res.status,
      country: target.country,
      trackId: app.trackId,
      bundleId: app.bundleId ?? null,
      trackName: app.trackName ?? null,
      version: app.version ?? null,
      releaseDate: app.currentVersionReleaseDate ?? null,
      releaseNotes: app.releaseNotes ?? null,
      rating: app.averageUserRating ?? null,
      price: typeof app.price === "number" ? app.price.toFixed(2) : null,
      currency: app.currency ? app.currency.toUpperCase() : null,
    };

    const hasValidPrice =
      typeof app.price === "number" &&
      typeof app.currency === "string" &&
      /^[A-Z]{3}$/i.test(app.currency);

    return NormalizedCaptureSchema.parse({
      sourceType: "APP_APPLE_STORE",
      capturedAt: new Date().toISOString(),
      contentText,
      structuredData,
      numericObservation: hasValidPrice
        ? {
            value: app.price!.toFixed(2),
            currencyCode: app.currency!.toUpperCase(),
            semanticType: "price",
          }
        : null,
      contentHash: computeCaptureContentHash({ contentText, structuredData }),
      sourceRevision: app.version ?? null,
      warnings: [],
    });
  }
}
