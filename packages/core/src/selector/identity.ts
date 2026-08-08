// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import { normalizeText } from "../normalization/text.js";

export const SelectorIdentitySchema = z.object({
  primarySelector: z.string().trim().min(1).max(500),
  fallbackSelectors: z.array(z.string().trim().min(1).max(500)).max(5).default([]),
  tagName: z.string().trim().min(1).max(40),
  stableAttributes: z
    .record(z.string().trim().min(1).max(60), z.string().trim().max(300))
    .default({}),
  parentFingerprint: z.string().trim().max(300).optional(),
  textFingerprint: z.string().trim().max(500).optional(),
  savedTextSample: z.string().trim().max(1000).optional(),
  confidenceAtCreation: z.number().min(0).max(1),
  selectorVersion: z.literal(1).default(1),
});

export type SelectorIdentity = z.infer<typeof SelectorIdentitySchema>;

export interface SelectorCandidateSignal {
  tagName: string;
  stableAttributes: Record<string, string>;
  textSample: string;
}

export type SelectorResolutionResult =
  | {
      ok: true;
      usedFallback: boolean;
      selector: string;
      candidateIndex: number;
      fallbackIndex: number | null;
      confidence: number;
    }
  | {
      ok: false;
      errorCode: "SELECTOR_NOT_FOUND" | "SELECTOR_AMBIGUOUS";
      matchCount: number;
      reason: string;
    };

const UTILITY_PREFIX_RE = /^(sm|md|lg|xl|2xl|hover|focus|active|disabled|dark|group|peer|aria):/;
const HASHED_CLASS_RE = /^(css|sc|emotion|styled|jsx)-[a-z0-9_-]{4,}$/i;

export function isGeneratedOrUtilityClass(className: string): boolean {
  const trimmed = className.trim();
  if (!trimmed || trimmed.length > 48) {
    return true;
  }
  if (trimmed.includes("[") || trimmed.includes("]") || trimmed.includes("!")) {
    return true;
  }
  if (UTILITY_PREFIX_RE.test(trimmed) || HASHED_CLASS_RE.test(trimmed)) {
    return true;
  }
  if (trimmed.includes("__") && /_[a-zA-Z0-9]{5,}$/.test(trimmed)) {
    return true;
  }
  // Reject CSS-in-JS / Vite / Next hashed tokens like "Price_root_a9f3k1" or "x1a2b3c4d".
  const lastSegment = trimmed.split(/[_-]/).pop() ?? "";
  if (lastSegment.length >= 6 && /[a-z]/i.test(lastSegment) && /\d/.test(lastSegment)) {
    return true;
  }
  return false;
}

function computeTextOverlapScore(observedText: string, expectedText: string | undefined): number {
  if (!expectedText) {
    return 1;
  }
  const expectedNorm = normalizeText(expectedText, { caseInsensitive: true });
  const observedNorm = normalizeText(observedText, { caseInsensitive: true });
  if (!expectedNorm || !observedNorm) {
    return expectedNorm === observedNorm ? 1 : 0;
  }
  if (observedNorm === expectedNorm) {
    return 1;
  }

  const expectedTokens = new Set(expectedNorm.split(" ").filter((token) => token.length > 0));
  const observedTokens = new Set(observedNorm.split(" ").filter((token) => token.length > 0));
  if (expectedTokens.size === 0 || observedTokens.size === 0) {
    return 0;
  }

  let shared = 0;
  for (const token of expectedTokens) {
    if (observedTokens.has(token)) {
      shared += 1;
    }
  }
  return shared / expectedTokens.size;
}

export function computeCandidateIdentityConfidence(
  candidate: SelectorCandidateSignal,
  identity: SelectorIdentity,
): number {
  if (candidate.tagName.toLowerCase() !== identity.tagName.toLowerCase()) {
    return 0;
  }

  const expectedAttrs = Object.entries(identity.stableAttributes);
  const textScore = computeTextOverlapScore(
    candidate.textSample,
    identity.textFingerprint ?? identity.savedTextSample,
  );

  if (expectedAttrs.length === 0) {
    return Number((0.75 + 0.25 * textScore).toFixed(3));
  }

  let matchedAttrs = 0;
  for (const [key, value] of expectedAttrs) {
    if (candidate.stableAttributes[key] === value) {
      matchedAttrs += 1;
    }
  }
  const attrRatio = matchedAttrs / expectedAttrs.length;
  return Number((0.35 + 0.55 * attrRatio + 0.1 * textScore).toFixed(3));
}

export function resolveSelectorMatch(input: {
  primaryCandidates: SelectorCandidateSignal[];
  fallbackCandidatesBySelector: SelectorCandidateSignal[][];
  identity: SelectorIdentity;
}): SelectorResolutionResult {
  const { primaryCandidates, fallbackCandidatesBySelector, identity } = input;

  if (primaryCandidates.length > 1) {
    return {
      ok: false,
      errorCode: "SELECTOR_AMBIGUOUS",
      matchCount: primaryCandidates.length,
      reason: `Primary selector matched ${primaryCandidates.length} elements instead of one`,
    };
  }

  if (primaryCandidates.length === 1) {
    const candidate = primaryCandidates[0];
    if (!candidate) {
      return {
        ok: false,
        errorCode: "SELECTOR_NOT_FOUND",
        matchCount: 0,
        reason: "Primary selector produced an empty candidate",
      };
    }

    const confidence = computeCandidateIdentityConfidence(candidate, identity);
    // Tag mismatch (score 0) or dramatic identity drift enters review instead of guessing.
    if (confidence < 0.5) {
      return {
        ok: false,
        errorCode: "SELECTOR_NOT_FOUND",
        matchCount: 0,
        reason: "Element matched by primary selector no longer matches the saved element identity",
      };
    }

    return {
      ok: true,
      usedFallback: false,
      selector: identity.primarySelector,
      candidateIndex: 0,
      fallbackIndex: null,
      confidence,
    };
  }

  let sawAmbiguousFallback = false;
  for (let i = 0; i < identity.fallbackSelectors.length; i += 1) {
    const selector = identity.fallbackSelectors[i];
    const candidates = fallbackCandidatesBySelector[i] ?? [];
    if (!selector) {
      continue;
    }
    if (candidates.length > 1) {
      sawAmbiguousFallback = true;
      continue;
    }
    if (candidates.length === 1) {
      const candidate = candidates[0];
      if (!candidate) {
        continue;
      }
      const confidence = computeCandidateIdentityConfidence(candidate, identity);
      if (confidence >= 0.7) {
        return {
          ok: true,
          usedFallback: true,
          selector,
          candidateIndex: 0,
          fallbackIndex: i,
          confidence,
        };
      }
    }
  }

  return {
    ok: false,
    errorCode: sawAmbiguousFallback ? "SELECTOR_AMBIGUOUS" : "SELECTOR_NOT_FOUND",
    matchCount: sawAmbiguousFallback ? 2 : 0,
    reason: sawAmbiguousFallback
      ? "Fallback selectors matched multiple candidate elements"
      : "Configured selector matched zero elements",
  };
}
