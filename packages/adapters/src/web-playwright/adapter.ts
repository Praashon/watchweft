// SPDX-License-Identifier: Apache-2.0
import {
  computeCaptureContentHash,
  NormalizedCaptureSchema,
  normalizeText,
  SelectorIdentitySchema,
  type CaptureContext,
  type NormalizedCapture,
  type TrackerAdapter,
} from "@watchweft/core";
import { signWorkerRequest, validateTargetUrl } from "@watchweft/security";
import { request as undiciRequest } from "undici";
import { z } from "zod";
import { CaptureFailureError } from "../errors.js";

export const WebPlaywrightConfigSchema = z.object({
  cssSelector: z.string().trim().min(1).max(500).optional(),
  selectorIdentity: SelectorIdentitySchema.optional(),
  captureScreenshot: z.boolean().optional(),
  caseInsensitive: z.boolean().optional(),
});

export type WebPlaywrightConfig = z.infer<typeof WebPlaywrightConfigSchema>;

const BrowserWorkerResponseSchema = z.object({
  ok: z.literal(true),
  result: z.object({
    finalUrl: z.string().url(),
    httpStatus: z.number().int().nullable(),
    title: z.string().nullable(),
    bodyText: z.string(),
    resolvedSelector: z.string().nullable(),
    selectorMatchCount: z.number().int().min(0),
    usedFallbackIndex: z.number().int().nullable(),
    screenshotPngBase64: z.string().nullable(),
  }),
});

export interface WebPlaywrightAdapterOptions {
  browserWorkerUrl?: string;
  captureEgressProxyUrl?: string;
  workerSigningSecret?: string;
  maxDurationMs?: number;
}

export class WebPlaywrightAdapter implements TrackerAdapter<WebPlaywrightConfig> {
  readonly sourceType = "WEB_PLAYWRIGHT" as const;
  private readonly options: WebPlaywrightAdapterOptions;

  constructor(options: WebPlaywrightAdapterOptions = {}) {
    this.options = options;
  }

  validateConfig(config: unknown): WebPlaywrightConfig {
    return WebPlaywrightConfigSchema.parse(config ?? {});
  }

  async validateTarget(input: string): Promise<URL> {
    try {
      return validateTargetUrl(input);
    } catch (error: unknown) {
      throw new CaptureFailureError({
        code: "SSRF_BLOCKED",
        message: error instanceof Error ? error.message : "Invalid or restricted target URL",
        retryable: false,
      });
    }
  }

  async capture(context: CaptureContext): Promise<NormalizedCapture> {
    const browserWorkerUrl = this.options.browserWorkerUrl?.trim();
    const egressProxyUrl = this.options.captureEgressProxyUrl?.trim();
    const signingSecret = this.options.workerSigningSecret?.trim();

    if (!browserWorkerUrl || !egressProxyUrl || !signingSecret || signingSecret.length < 16) {
      throw new CaptureFailureError({
        code: "BROWSER_ISOLATION_UNAVAILABLE",
        message:
          "Browser capture is disabled because isolated browser-worker and egress-proxy credentials are not configured.",
        retryable: false,
      });
    }

    const config = this.validateConfig(context.config);
    const primarySelector = config.selectorIdentity?.primarySelector ?? config.cssSelector;
    const fallbackSelectors = config.selectorIdentity?.fallbackSelectors ?? [];

    const payloadBody = JSON.stringify({
      monitorId: context.monitorId,
      targetUrl: context.target.toString(),
      cssSelector: primarySelector,
      fallbackSelectors,
      captureScreenshot: config.captureScreenshot ?? false,
      timeoutMs: this.options.maxDurationMs ?? 15000,
    });

    const workerUrl = new URL("/capture", browserWorkerUrl);
    const headers = signWorkerRequest({
      secret: signingSecret,
      timestampSec: Math.floor(Date.now() / 1000),
      method: "POST",
      path: workerUrl.pathname,
      body: payloadBody,
    });

    let responseStatus: number;
    let responseText: string;
    try {
      // Request goes exclusively to the operator-configured internal browser-worker service, never arbitrary targets.
      const res = await undiciRequest(workerUrl.toString(), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...headers,
        },
        body: payloadBody,
        signal: context.signal,
      });
      responseStatus = res.statusCode;
      responseText = await res.body.text();
    } catch {
      throw new CaptureFailureError({
        code: "TRANSPORT_ERROR",
        message: "Browser worker service is unreachable",
        retryable: true,
      });
    }

    if (responseStatus >= 400) {
      throw new CaptureFailureError({
        code: responseStatus === 503 ? "BROWSER_ISOLATION_UNAVAILABLE" : "TRANSPORT_ERROR",
        message: `Browser worker rejected or failed the capture (HTTP ${responseStatus})`,
        retryable: responseStatus >= 500 && responseStatus !== 503,
        httpStatus: responseStatus,
      });
    }

    const parsed = BrowserWorkerResponseSchema.parse(JSON.parse(responseText));
    const result = parsed.result;

    if (primarySelector) {
      if (result.selectorMatchCount === 0) {
        throw new CaptureFailureError({
          code: "SELECTOR_NOT_FOUND",
          message: "Selected section could not be found after page scripts loaded",
          retryable: false,
          httpStatus: result.httpStatus,
        });
      }
      if (result.selectorMatchCount > 1 && result.resolvedSelector === null) {
        throw new CaptureFailureError({
          code: "SELECTOR_AMBIGUOUS",
          message: `Configured selector matched ${result.selectorMatchCount} elements`,
          retryable: false,
          httpStatus: result.httpStatus,
        });
      }
    }

    const warnings: string[] = [];
    if (result.usedFallbackIndex !== null) {
      warnings.push("Primary selector missed; matched using backup element identity.");
    }

    const contentText = normalizeText(result.bodyText, {
      caseInsensitive: config.caseInsensitive,
    });

    const structuredData: Record<string, unknown> = {
      httpStatus: result.httpStatus,
      finalUrl: result.finalUrl,
      title: result.title,
      selector: result.resolvedSelector ?? primarySelector ?? null,
      screenshotPngBase64: result.screenshotPngBase64,
    };

    const contentHash = computeCaptureContentHash({
      contentText,
      structuredData: {
        ...structuredData,
        screenshotPngBase64: undefined,
      },
    });

    return NormalizedCaptureSchema.parse({
      sourceType: "WEB_PLAYWRIGHT",
      capturedAt: new Date().toISOString(),
      contentText,
      structuredData,
      numericObservation: null,
      contentHash,
      sourceRevision: null,
      warnings,
    });
  }
}
