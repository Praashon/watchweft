// SPDX-License-Identifier: Apache-2.0
import { testSelectorOnHtml } from "@watchweft/adapters";
import { normalizeText, SelectorIdentitySchema } from "@watchweft/core";
import {
  buildIsolatedPreviewDocument,
  generatePreviewNonce,
  safeFetch,
  SsrfTransportError,
  validateTargetUrl,
} from "@watchweft/security";
import { z } from "zod";
import type { AuthenticatedActor } from "@/lib/auth/types";
import { parseWebEnv } from "@/lib/env";
import { PreviewTargetError, RateLimitExceededError } from "@/lib/http";

export const PreviewRequestSchema = z.object({
  targetUrl: z.string().trim().min(1, "Enter a web page address to preview").max(2048),
  cssSelector: z.string().trim().min(1).max(500).optional(),
  selectorIdentity: SelectorIdentitySchema.optional(),
});

const PREVIEW_RATE_WINDOW_MS = 5 * 60 * 1000;
const PREVIEW_RATE_LIMIT = 15;
const previewHistoryByUser = new Map<string, number[]>();

function assertPreviewRateLimit(userId: string, nowMs: number): void {
  const existing = (previewHistoryByUser.get(userId) ?? []).filter(
    (ts) => nowMs - ts < PREVIEW_RATE_WINDOW_MS,
  );
  if (existing.length >= PREVIEW_RATE_LIMIT) {
    const oldest = existing[0] ?? nowMs;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + PREVIEW_RATE_WINDOW_MS - nowMs) / 1000),
    );
    previewHistoryByUser.set(userId, existing);
    throw new RateLimitExceededError(
      `Too many page previews requested. Try again in ${retryAfterSeconds} seconds.`,
      retryAfterSeconds,
    );
  }
  existing.push(nowMs);
  previewHistoryByUser.set(userId, existing);
}

function extractTitleTag(rawHtml: string): string | null {
  const match = rawHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!match?.[1]) {
    return null;
  }
  const normalized = normalizeText(match[1]);
  return normalized.length > 0 ? normalized.slice(0, 160) : null;
}

export async function generateSanitizedPagePreview(actor: AuthenticatedActor, rawBody: unknown) {
  const input = PreviewRequestSchema.parse(rawBody);
  assertPreviewRateLimit(actor.userId, Date.now());

  const env = parseWebEnv();

  let validatedUrl: URL;
  try {
    validatedUrl = validateTargetUrl(input.targetUrl);
  } catch (error: unknown) {
    throw new PreviewTargetError(
      "INVALID_URL",
      error instanceof Error
        ? error.message
        : "Enter a valid public http:// or https:// web address",
      400,
    );
  }

  let response;
  try {
    response = await safeFetch(validatedUrl.toString(), {
      method: "GET",
      maxResponseBytes: env.MAX_RESPONSE_BYTES,
      maxDurationMs: env.MAX_CAPTURE_DURATION_MS,
      signal: AbortSignal.timeout(env.MAX_CAPTURE_DURATION_MS),
    });
  } catch (error: unknown) {
    if (error instanceof SsrfTransportError) {
      const status = error.code === "REQUEST_TIMEOUT" || error.code === "NETWORK_ERROR" ? 502 : 400;
      throw new PreviewTargetError(error.code, error.message, status);
    }
    throw new PreviewTargetError("PREVIEW_FETCH_FAILED", "Could not load this web page", 502);
  }

  if (response.status >= 400) {
    const hint =
      response.status === 401 || response.status === 403
        ? "This website denied access to automated checks (HTTP " + response.status + ")."
        : response.status === 404
          ? "This page was not found (HTTP 404). Check the web address and try again."
          : "The website returned an error (HTTP " + response.status + ").";
    throw new PreviewTargetError("UPSTREAM_HTTP_ERROR", hint, 502);
  }

  const nonce = generatePreviewNonce();
  const pageTitle = extractTitleTag(response.bodyText);
  const previewHtml = buildIsolatedPreviewDocument({
    rawHtml: response.bodyText,
    nonce,
    pageTitle,
  });

  const fullTextSample = testSelectorOnHtml(response.bodyText, {}).extractedText.slice(0, 800);
  const selectorTestResult =
    input.selectorIdentity || input.cssSelector
      ? testSelectorOnHtml(response.bodyText, {
          selectorIdentity: input.selectorIdentity,
          cssSelector: input.cssSelector,
        })
      : null;

  return {
    finalUrl: response.finalUrl.toString(),
    title: pageTitle,
    nonce,
    previewHtml,
    fullTextSample,
    selectorTestResult,
    warnings: selectorTestResult?.warnings ?? [],
  };
}
