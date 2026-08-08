// SPDX-License-Identifier: Apache-2.0
import {
  computeCaptureContentHash,
  NormalizedCaptureSchema,
  normalizeText,
  resolveSelectorMatch,
  SelectorIdentitySchema,
  type CaptureContext,
  type NormalizedCapture,
  type SelectorCandidateSignal,
  type SelectorIdentity,
  type TrackerAdapter,
} from "@watchweft/core";
import {
  safeFetch,
  SsrfTransportError,
  validateTargetUrl,
  type DnsResolver,
} from "@watchweft/security";
import * as cheerio from "cheerio";
import { z } from "zod";
import { CaptureFailureError } from "../errors.js";

export const WebStaticConfigSchema = z.object({
  cssSelector: z.string().trim().min(1).max(500).optional(),
  selectorIdentity: SelectorIdentitySchema.optional(),
  ignoreSelectors: z.array(z.string().trim().min(1).max(500)).max(20).optional(),
  caseInsensitive: z.boolean().optional(),
});

export type WebStaticConfig = z.infer<typeof WebStaticConfigSchema>;

export interface WebStaticTransportOverrides {
  maxResponseBytes?: number;
  maxDurationMs?: number;
  allowedPorts?: number[];
  dnsResolver?: DnsResolver;
  allowLoopbackForTests?: boolean;
}

const NON_CONTENT_ELEMENTS = "script, style, noscript, template";
const STABLE_ATTR_KEYS = ["data-testid", "data-qa", "data-test", "itemprop", "aria-label", "role"];

function extractCandidateSignals(
  $: cheerio.CheerioAPI,
  selector: string,
): {
  elements: ReturnType<cheerio.CheerioAPI>;
  signals: SelectorCandidateSignal[];
} {
  let elements: ReturnType<cheerio.CheerioAPI>;
  try {
    elements = $(selector);
  } catch {
    throw new CaptureFailureError({
      code: "INVALID_SELECTOR",
      message: "Configured CSS selector is invalid",
      retryable: false,
    });
  }

  const signals: SelectorCandidateSignal[] = [];
  elements.each((_idx, el) => {
    const wrapped = $(el);
    const stableAttributes: Record<string, string> = {};
    for (const key of STABLE_ATTR_KEYS) {
      const value = wrapped.attr(key);
      if (value && value.trim()) {
        stableAttributes[key] = value.trim();
      }
    }
    const rawTag = "tagName" in el && typeof el.tagName === "string" ? el.tagName : "div";
    signals.push({
      tagName: rawTag.toLowerCase(),
      stableAttributes,
      textSample: normalizeText(wrapped.text()).slice(0, 500),
    });
  });

  return { elements, signals };
}

export interface SelectorTestResult {
  status: "MATCHED" | "FALLBACK_MATCHED" | "NOT_FOUND" | "AMBIGUOUS" | "INVALID_SELECTOR";
  matchCount: number;
  resolvedSelector: string | null;
  extractedText: string;
  confidence: number;
  warnings: string[];
}

export function testSelectorOnHtml(
  rawHtml: string,
  input: { cssSelector?: string; selectorIdentity?: SelectorIdentity; ignoreSelectors?: string[] },
): SelectorTestResult {
  const $ = cheerio.load(rawHtml);
  const warnings: string[] = [];

  if (input.selectorIdentity) {
    try {
      const primary = extractCandidateSignals($, input.selectorIdentity.primarySelector);
      const fallbackGroups: SelectorCandidateSignal[][] = [];
      for (const fallbackSelector of input.selectorIdentity.fallbackSelectors) {
        try {
          fallbackGroups.push(extractCandidateSignals($, fallbackSelector).signals);
        } catch {
          fallbackGroups.push([]);
        }
      }

      const resolution = resolveSelectorMatch({
        primaryCandidates: primary.signals,
        fallbackCandidatesBySelector: fallbackGroups,
        identity: input.selectorIdentity,
      });

      if (!resolution.ok) {
        return {
          status: resolution.errorCode === "SELECTOR_AMBIGUOUS" ? "AMBIGUOUS" : "NOT_FOUND",
          matchCount: resolution.matchCount,
          resolvedSelector: null,
          extractedText: "",
          confidence: 0,
          warnings: [resolution.reason],
        };
      }

      const matched = $(resolution.selector).first().clone();
      matched.find(NON_CONTENT_ELEMENTS).remove();
      for (const ignoreSel of input.ignoreSelectors ?? []) {
        try {
          matched.find(ignoreSel).remove();
        } catch {
          warnings.push(`Ignored invalid ignoreSelector: ${ignoreSel}`);
        }
      }

      if (resolution.usedFallback) {
        warnings.push("Primary selector missed; matched using backup element identity.");
      }

      return {
        status: resolution.usedFallback ? "FALLBACK_MATCHED" : "MATCHED",
        matchCount: 1,
        resolvedSelector: resolution.selector,
        extractedText: normalizeText(matched.text()),
        confidence: resolution.confidence,
        warnings,
      };
    } catch (error: unknown) {
      if (error instanceof CaptureFailureError && error.code === "INVALID_SELECTOR") {
        return {
          status: "INVALID_SELECTOR",
          matchCount: 0,
          resolvedSelector: null,
          extractedText: "",
          confidence: 0,
          warnings: [error.message],
        };
      }
      throw error;
    }
  }

  if (input.cssSelector) {
    let matched: ReturnType<typeof $>;
    try {
      matched = $(input.cssSelector);
    } catch {
      return {
        status: "INVALID_SELECTOR",
        matchCount: 0,
        resolvedSelector: null,
        extractedText: "",
        confidence: 0,
        warnings: ["Configured CSS selector is invalid"],
      };
    }

    if (matched.length === 0) {
      return {
        status: "NOT_FOUND",
        matchCount: 0,
        resolvedSelector: null,
        extractedText: "",
        confidence: 0,
        warnings: ["Configured CSS selector matched zero elements"],
      };
    }

    if (matched.length > 1) {
      return {
        status: "AMBIGUOUS",
        matchCount: matched.length,
        resolvedSelector: null,
        extractedText: "",
        confidence: 0,
        warnings: [`Configured CSS selector matched ${matched.length} elements`],
      };
    }

    const cloned = matched.first().clone();
    cloned.find(NON_CONTENT_ELEMENTS).remove();
    for (const ignoreSel of input.ignoreSelectors ?? []) {
      try {
        cloned.find(ignoreSel).remove();
      } catch {
        warnings.push(`Ignored invalid ignoreSelector: ${ignoreSel}`);
      }
    }

    return {
      status: "MATCHED",
      matchCount: 1,
      resolvedSelector: input.cssSelector,
      extractedText: normalizeText(cloned.text()),
      confidence: 0.9,
      warnings,
    };
  }

  $(NON_CONTENT_ELEMENTS).remove();
  const bodyEl = $("body");
  return {
    status: "MATCHED",
    matchCount: 1,
    resolvedSelector: null,
    extractedText: normalizeText(bodyEl.length > 0 ? bodyEl.first().text() : $.root().text()),
    confidence: 1,
    warnings,
  };
}

function parseRetryAfterSeconds(headerValue: string | undefined): number | null {
  if (!headerValue) {
    return null;
  }
  const trimmed = headerValue.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number.parseInt(trimmed, 10);
    return Number.isFinite(seconds) && seconds >= 0 ? Math.min(seconds, 86400) : null;
  }
  const parsedDateMs = Date.parse(trimmed);
  if (Number.isFinite(parsedDateMs)) {
    const deltaSeconds = Math.ceil((parsedDateMs - Date.now()) / 1000);
    return Math.max(0, Math.min(deltaSeconds, 86400));
  }
  return null;
}

function looksLikeBotOrCaptchaChallenge(
  status: number,
  headers: Record<string, string>,
  bodyText: string,
): boolean {
  if (headers["cf-mitigated"]?.toLowerCase() === "challenge") {
    return true;
  }
  if (status === 403 || status === 429 || status === 503 || status === 200) {
    const hasWidgetMarker =
      bodyText.includes('class="g-recaptcha"') ||
      bodyText.includes('class="h-captcha"') ||
      bodyText.includes('class="cf-turnstile"') ||
      bodyText.includes('id="challenge-running"') ||
      bodyText.includes("Attention Required! | Cloudflare");
    if (hasWidgetMarker) {
      return true;
    }
  }
  return false;
}

function mapSsrfErrorToCaptureFailure(error: SsrfTransportError): CaptureFailureError {
  const retryable = error.code === "REQUEST_TIMEOUT" || error.code === "NETWORK_ERROR";
  const mappedCode =
    error.code === "REQUEST_TIMEOUT" || error.code === "NETWORK_ERROR"
      ? "TRANSPORT_ERROR"
      : "SSRF_BLOCKED";

  return new CaptureFailureError({
    code: mappedCode,
    message: `${error.code}: ${error.message}`,
    retryable,
  });
}

export class WebStaticAdapter implements TrackerAdapter<WebStaticConfig> {
  readonly sourceType = "WEB_STATIC" as const;
  private readonly transportDefaults: WebStaticTransportOverrides;

  constructor(transportDefaults: WebStaticTransportOverrides = {}) {
    this.transportDefaults = transportDefaults;
  }

  validateConfig(config: unknown): WebStaticConfig {
    return WebStaticConfigSchema.parse(config ?? {});
  }

  async validateTarget(input: string): Promise<URL> {
    try {
      return validateTargetUrl(input, {
        allowedPorts: this.transportDefaults.allowedPorts,
      });
    } catch (error: unknown) {
      if (error instanceof SsrfTransportError) {
        throw mapSsrfErrorToCaptureFailure(error);
      }
      throw error;
    }
  }

  async capture(context: CaptureContext): Promise<NormalizedCapture> {
    const config = this.validateConfig(context.config);
    const requestHeaders: Record<string, string> = {};
    if (context.previousEtag) {
      requestHeaders["if-none-match"] = context.previousEtag;
    }

    let response;
    try {
      response = await safeFetch(context.target.toString(), {
        method: "GET",
        headers: requestHeaders,
        signal: context.signal,
        maxResponseBytes: this.transportDefaults.maxResponseBytes,
        maxDurationMs: this.transportDefaults.maxDurationMs,
        allowedPorts: this.transportDefaults.allowedPorts,
        dnsResolver: this.transportDefaults.dnsResolver,
        allowLoopbackForTests: this.transportDefaults.allowLoopbackForTests,
      });
    } catch (error: unknown) {
      if (error instanceof SsrfTransportError) {
        throw mapSsrfErrorToCaptureFailure(error);
      }
      throw new CaptureFailureError({
        code: "TRANSPORT_ERROR",
        message: "Static fetch failed unexpectedly",
        retryable: true,
      });
    }

    if (response.status === 429) {
      throw new CaptureFailureError({
        code: "RATE_LIMITED",
        message: "Target returned HTTP 429 rate limit",
        retryable: true,
        httpStatus: 429,
        retryAfterSeconds: parseRetryAfterSeconds(response.headers["retry-after"]),
      });
    }

    if (looksLikeBotOrCaptchaChallenge(response.status, response.headers, response.bodyText)) {
      throw new CaptureFailureError({
        code: "BLOCKED_BY_TARGET",
        message: "Target returned an anti-bot or CAPTCHA challenge",
        retryable: false,
        httpStatus: response.status,
      });
    }

    if (response.status === 401 || response.status === 403) {
      throw new CaptureFailureError({
        code: "ACCESS_DENIED",
        message: `Target returned HTTP ${response.status}`,
        retryable: false,
        httpStatus: response.status,
      });
    }

    if (response.status === 404 || response.status === 410) {
      throw new CaptureFailureError({
        code: "NOT_FOUND",
        message: `Target returned HTTP ${response.status}`,
        retryable: false,
        httpStatus: response.status,
      });
    }

    if (response.status >= 500) {
      throw new CaptureFailureError({
        code: "UPSTREAM_SERVER_ERROR",
        message: `Target returned HTTP ${response.status}`,
        retryable: true,
        httpStatus: response.status,
      });
    }

    if (response.status >= 400) {
      throw new CaptureFailureError({
        code: "TRANSPORT_ERROR",
        message: `Target returned HTTP ${response.status}`,
        retryable: false,
        httpStatus: response.status,
      });
    }

    const warnings: string[] = [];
    const $ = cheerio.load(response.bodyText);
    const title = normalizeText($("title").first().text());

    let rawExtractedText: string;

    if (config.selectorIdentity) {
      const tested = testSelectorOnHtml(response.bodyText, {
        selectorIdentity: config.selectorIdentity,
        ignoreSelectors: config.ignoreSelectors,
      });
      if (tested.status === "INVALID_SELECTOR") {
        throw new CaptureFailureError({
          code: "INVALID_SELECTOR",
          message: tested.warnings[0] ?? "Configured CSS selector is invalid",
          retryable: false,
          httpStatus: response.status,
        });
      }
      if (tested.status === "NOT_FOUND") {
        throw new CaptureFailureError({
          code: "SELECTOR_NOT_FOUND",
          message: tested.warnings[0] ?? "Configured selector matched zero elements",
          retryable: false,
          httpStatus: response.status,
        });
      }
      if (tested.status === "AMBIGUOUS") {
        throw new CaptureFailureError({
          code: "SELECTOR_AMBIGUOUS",
          message: tested.warnings[0] ?? "Configured selector matched multiple elements",
          retryable: false,
          httpStatus: response.status,
        });
      }
      rawExtractedText = tested.extractedText;
      warnings.push(...tested.warnings);
    } else if (config.cssSelector) {
      let matched: ReturnType<typeof $>;
      try {
        matched = $(config.cssSelector);
      } catch {
        throw new CaptureFailureError({
          code: "INVALID_SELECTOR",
          message: "Configured CSS selector is invalid",
          retryable: false,
          httpStatus: response.status,
        });
      }

      if (matched.length === 0) {
        throw new CaptureFailureError({
          code: "SELECTOR_NOT_FOUND",
          message: "Configured CSS selector matched zero elements",
          retryable: false,
          httpStatus: response.status,
        });
      }

      if (matched.length > 1) {
        throw new CaptureFailureError({
          code: "SELECTOR_AMBIGUOUS",
          message: `Configured CSS selector matched ${matched.length} elements`,
          retryable: false,
          httpStatus: response.status,
        });
      }

      const cloned = matched.first().clone();
      cloned.find(NON_CONTENT_ELEMENTS).remove();
      for (const ignoreSel of config.ignoreSelectors ?? []) {
        try {
          cloned.find(ignoreSel).remove();
        } catch {
          warnings.push(`Ignored invalid ignoreSelector: ${ignoreSel}`);
        }
      }
      rawExtractedText = cloned.text();
    } else {
      $(NON_CONTENT_ELEMENTS).remove();
      for (const ignoreSel of config.ignoreSelectors ?? []) {
        try {
          $(ignoreSel).remove();
        } catch {
          warnings.push(`Ignored invalid ignoreSelector: ${ignoreSel}`);
        }
      }
      const bodyEl = $("body");
      rawExtractedText = bodyEl.length > 0 ? bodyEl.first().text() : $.root().text();
    }

    const contentText = normalizeText(rawExtractedText, {
      caseInsensitive: config.caseInsensitive,
    });

    if (contentText.length === 0) {
      warnings.push("Extracted text content was empty after normalization");
    }

    const structuredData: Record<string, unknown> = {
      httpStatus: response.status,
      contentType: response.contentType,
      finalUrl: response.finalUrl.toString(),
      title: title || null,
      selector: config.cssSelector ?? null,
    };

    const contentHash = computeCaptureContentHash({
      contentText,
      structuredData,
    });

    return NormalizedCaptureSchema.parse({
      sourceType: "WEB_STATIC",
      capturedAt: new Date().toISOString(),
      contentText,
      structuredData,
      numericObservation: null,
      contentHash,
      sourceRevision: response.headers.etag ?? null,
      warnings,
    });
  }
}

export const webStaticAdapter = new WebStaticAdapter();
