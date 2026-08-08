// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import {
  isGeneratedOrUtilityClass,
  resolveSelectorMatch,
  SelectorIdentitySchema,
} from "../selector/identity.js";

describe("selector identity and resilience", () => {
  it("filters CSS-in-JS and utility classes accurately", () => {
    expect(isGeneratedOrUtilityClass("css-1x9abc")).toBe(true);
    expect(isGeneratedOrUtilityClass("sc-abcdef")).toBe(true);
    expect(isGeneratedOrUtilityClass("hover:bg-red-500")).toBe(true);
    expect(isGeneratedOrUtilityClass("w-[240px]")).toBe(true);
    expect(isGeneratedOrUtilityClass("Card_root_a9f3k1")).toBe(true);
    expect(isGeneratedOrUtilityClass("product-price")).toBe(false);
    expect(isGeneratedOrUtilityClass("release-tag")).toBe(false);
  });

  it("uses primary selector when unique and matching tag/attributes", () => {
    const identity = SelectorIdentitySchema.parse({
      primarySelector: '[data-testid="price"]',
      fallbackSelectors: ["main > span.price"],
      tagName: "span",
      stableAttributes: { "data-testid": "price" },
      savedTextSample: "USD 79.00",
      confidenceAtCreation: 0.95,
    });

    const result = resolveSelectorMatch({
      primaryCandidates: [
        {
          tagName: "span",
          stableAttributes: { "data-testid": "price" },
          textSample: "USD 74.00",
        },
      ],
      fallbackCandidatesBySelector: [],
      identity,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.usedFallback).toBe(false);
      expect(result.confidence).toBeGreaterThanOrEqual(0.9);
    }
  });

  it("rejects ambiguous primary matches without picking the first candidate", () => {
    const identity = SelectorIdentitySchema.parse({
      primarySelector: ".price",
      fallbackSelectors: ["#main-price"],
      tagName: "span",
      stableAttributes: {},
      confidenceAtCreation: 0.65,
    });

    const result = resolveSelectorMatch({
      primaryCandidates: [
        { tagName: "span", stableAttributes: {}, textSample: "USD 10.00" },
        { tagName: "span", stableAttributes: {}, textSample: "USD 20.00" },
      ],
      fallbackCandidatesBySelector: [
        [{ tagName: "span", stableAttributes: {}, textSample: "USD 10.00" }],
      ],
      identity,
    });

    expect(result).toMatchObject({
      ok: false,
      errorCode: "SELECTOR_AMBIGUOUS",
      matchCount: 2,
    });
  });

  it("resolves via unique high-confidence fallback when primary disappears, and fails on low confidence or drift", () => {
    const identity = SelectorIdentitySchema.parse({
      primarySelector: "#old-price-id",
      fallbackSelectors: ['[data-testid="product-price"]'],
      tagName: "span",
      stableAttributes: { "data-testid": "product-price" },
      savedTextSample: "USD 99.00",
      confidenceAtCreation: 0.9,
    });

    const recovered = resolveSelectorMatch({
      primaryCandidates: [],
      fallbackCandidatesBySelector: [
        [
          {
            tagName: "span",
            stableAttributes: { "data-testid": "product-price" },
            textSample: "USD 89.00",
          },
        ],
      ],
      identity,
    });

    expect(recovered.ok).toBe(true);
    if (recovered.ok) {
      expect(recovered.usedFallback).toBe(true);
      expect(recovered.fallbackIndex).toBe(0);
    }

    const drifted = resolveSelectorMatch({
      primaryCandidates: [],
      fallbackCandidatesBySelector: [
        [
          {
            tagName: "div",
            stableAttributes: { "data-testid": "other" },
            textSample: "Footer links",
          },
        ],
      ],
      identity,
    });

    expect(drifted).toMatchObject({
      ok: false,
      errorCode: "SELECTOR_NOT_FOUND",
    });
  });
});
