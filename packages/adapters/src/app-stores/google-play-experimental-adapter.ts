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
import * as cheerio from "cheerio";
import { z } from "zod";
import { CaptureFailureError } from "../errors.js";
import type { AppStoreTransportOverrides } from "./apple-adapter.js";

export const GooglePlayExperimentalConfigSchema = z.object({
  country: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z]{2}$/)
    .default("us"),
  language: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z]{2}$/)
    .default("en"),
});

export type GooglePlayExperimentalConfig = z.infer<typeof GooglePlayExperimentalConfigSchema>;

const PLAY_PACKAGE_RE = /^[a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z0-9_]+)+$/;

export function extractGooglePlayTarget(
  input: string,
  defaults: { country?: string; language?: string } = {},
): { packageId: string; country: string; language: string } | null {
  const country = (defaults.country ?? "us").toLowerCase();
  const language = (defaults.language ?? "en").toLowerCase();
  const trimmed = input.trim();

  if (PLAY_PACKAGE_RE.test(trimmed)) {
    return { packageId: trimmed, country, language };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname.toLowerCase() !== "play.google.com") {
      return null;
    }
    const id = parsed.searchParams.get("id")?.trim();
    if (!id || !PLAY_PACKAGE_RE.test(id)) {
      return null;
    }
    const gl = parsed.searchParams.get("gl")?.trim().toLowerCase();
    const hl = parsed.searchParams.get("hl")?.trim().toLowerCase();
    return {
      packageId: id,
      country: gl && /^[a-z]{2}$/.test(gl) ? gl : country,
      language: hl && /^[a-z]{2}$/.test(hl) ? hl : language,
    };
  } catch {
    return null;
  }
}

export class GooglePlayExperimentalAdapter implements TrackerAdapter<GooglePlayExperimentalConfig> {
  readonly sourceType = "APP_GOOGLE_PLAY_EXPERIMENTAL" as const;
  private readonly overrides: AppStoreTransportOverrides;

  constructor(overrides: AppStoreTransportOverrides = {}) {
    this.overrides = overrides;
  }

  validateConfig(config: unknown): GooglePlayExperimentalConfig {
    return GooglePlayExperimentalConfigSchema.parse(config ?? {});
  }

  async validateTarget(input: string): Promise<URL> {
    const target = extractGooglePlayTarget(input);
    if (!target) {
      throw new CaptureFailureError({
        code: "SSRF_BLOCKED",
        message:
          "Enter a Google Play details URL (play.google.com/store/apps/details?id=...) or package ID",
        retryable: false,
      });
    }
    return new URL(
      `https://play.google.com/store/apps/details?id=${encodeURIComponent(target.packageId)}&hl=${target.language}&gl=${target.country}`,
    );
  }

  async capture(context: CaptureContext): Promise<NormalizedCapture> {
    const config = this.validateConfig(context.config);
    const target = extractGooglePlayTarget(context.target.toString(), config);
    if (!target) {
      throw new CaptureFailureError({
        code: "PARSE_UNSUPPORTED",
        message: "Target is not a valid Google Play listing",
        retryable: false,
      });
    }

    const baseUrl = (this.overrides.apiBaseUrl ?? "https://play.google.com").replace(/\/$/, "");
    const listingUrl = `${baseUrl}/store/apps/details?id=${encodeURIComponent(target.packageId)}&hl=${target.language}&gl=${target.country}`;
    const allowedPorts = this.overrides.allowLoopbackForTests
      ? [80, 443, new URL(baseUrl).port ? Number(new URL(baseUrl).port) : 80]
      : undefined;

    const res = await safeFetch(listingUrl, {
      method: "GET",
      allowedMimeTypes: ["text/html", "application/xhtml+xml"],
      maxResponseBytes: this.overrides.maxResponseBytes ?? 2 * 1024 * 1024,
      maxDurationMs: this.overrides.maxDurationMs ?? 15000,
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
        message: `Google Play listing "${target.packageId}" was not found`,
        retryable: false,
        httpStatus: 404,
      });
    }
    if (res.status === 403 || res.status === 429) {
      throw new CaptureFailureError({
        code: res.status === 429 ? "RATE_LIMITED" : "BLOCKED_BY_TARGET",
        message: `Google Play public listing returned HTTP ${res.status}`,
        retryable: res.status === 429,
        httpStatus: res.status,
      });
    }
    if (res.status >= 400) {
      throw new CaptureFailureError({
        code: res.status >= 500 ? "UPSTREAM_SERVER_ERROR" : "PARSE_UNSUPPORTED",
        message: `Google Play listing returned HTTP ${res.status}`,
        retryable: res.status >= 500,
        httpStatus: res.status,
      });
    }

    const $ = cheerio.load(res.bodyText);
    const extracted: {
      appName: string | null;
      version: string | null;
      rating: number | null;
      price: string | null;
      currency: string | null;
    } = {
      appName: null,
      version: null,
      rating: null,
      price: null,
      currency: null,
    };

    $("script[type='application/ld+json']").each((_idx, el) => {
      const rawJson = $(el).text();
      try {
        const parsed = JSON.parse(rawJson) as Record<string, unknown>;
        if (parsed["@type"] === "SoftwareApplication") {
          if (typeof parsed.name === "string" && parsed.name.trim()) {
            extracted.appName = normalizeText(parsed.name);
          }
          if (typeof parsed.softwareVersion === "string" && parsed.softwareVersion.trim()) {
            extracted.version = normalizeText(parsed.softwareVersion);
          }
          if (
            typeof parsed.aggregateRating === "object" &&
            parsed.aggregateRating !== null &&
            "ratingValue" in parsed.aggregateRating
          ) {
            const rv = Number((parsed.aggregateRating as { ratingValue?: unknown }).ratingValue);
            if (Number.isFinite(rv)) {
              extracted.rating = rv;
            }
          }
          const offers = parsed.offers;
          if (typeof offers === "object" && offers !== null) {
            const offerObj = Array.isArray(offers) ? offers[0] : offers;
            if (offerObj && typeof offerObj === "object") {
              const rawPrice = Number((offerObj as { price?: unknown }).price);
              const rawCur = (offerObj as { priceCurrency?: unknown }).priceCurrency;
              if (
                Number.isFinite(rawPrice) &&
                typeof rawCur === "string" &&
                /^[A-Z]{3}$/i.test(rawCur)
              ) {
                extracted.price = rawPrice.toFixed(2);
                extracted.currency = rawCur.toUpperCase();
              }
            }
          }
        }
      } catch {
        // Ignore malformed LD+JSON script tags.
      }
    });

    if (!extracted.appName) {
      const heading = normalizeText($("h1").first().text());
      extracted.appName = heading || null;
    }

    if (!extracted.appName && !extracted.version && extracted.rating === null) {
      throw new CaptureFailureError({
        code: "PARSE_UNSUPPORTED",
        message:
          "Experimental Google Play parser could not locate structured metadata on the returned page",
        retryable: false,
        httpStatus: res.status,
      });
    }

    const lines = [
      `Google Play (Experimental): ${extracted.appName ?? target.packageId}`,
      `Package: ${target.packageId} (${target.country.toUpperCase()})`,
      ...(extracted.version ? [`Version: ${extracted.version}`] : []),
      ...(extracted.price && extracted.currency
        ? [`Price: ${extracted.currency} ${extracted.price}`]
        : []),
      ...(extracted.rating !== null ? [`Rating: ${extracted.rating.toFixed(2)}`] : []),
    ];

    const contentText = normalizeText(lines.join("\n"));
    const structuredData: Record<string, unknown> = {
      httpStatus: res.status,
      experimental: true,
      packageId: target.packageId,
      country: target.country,
      language: target.language,
      appName: extracted.appName,
      version: extracted.version,
      rating: extracted.rating,
      price: extracted.price,
      currency: extracted.currency,
    };

    return NormalizedCaptureSchema.parse({
      sourceType: "APP_GOOGLE_PLAY_EXPERIMENTAL",
      capturedAt: new Date().toISOString(),
      contentText,
      structuredData,
      numericObservation:
        extracted.price && extracted.currency
          ? { value: extracted.price, currencyCode: extracted.currency, semanticType: "price" }
          : null,
      contentHash: computeCaptureContentHash({ contentText, structuredData }),
      sourceRevision: extracted.version,
      warnings: [
        "EXPERIMENTAL_ADAPTER: Google Play listing extraction is best-effort without an official public catalogue API; missing fields are never guessed.",
      ],
    });
  }
}
