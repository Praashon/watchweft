// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import {
  canonicalJsonStringify,
  computeCaptureContentHash,
  NormalizedCaptureSchema,
  normalizeText,
} from "../index.js";

describe("@watchweft/core normalization and hashing", () => {
  it("normalizes Unicode to NFC, strips zero-width chars, and collapses whitespace", () => {
    const decomposed = "Cafe\u0301  \u200B  $19.99\r\n\t   In   stock ";
    const result = normalizeText(decomposed);
    expect(result).toBe("Caf\u00E9 $19.99\nIn stock");
    expect(result.normalize("NFC")).toBe(result);
  });

  it("preserves case by default and supports optional case-insensitive folding", () => {
    expect(normalizeText("Release v2.0")).toBe("Release v2.0");
    expect(normalizeText("Release v2.0", { caseInsensitive: true })).toBe("release v2.0");
  });

  it("produces deterministic canonical JSON and identical SHA-256 hashes regardless of key order", () => {
    const jsonA = canonicalJsonStringify({ b: 1, a: { z: true, m: "ok" } });
    const jsonB = canonicalJsonStringify({ a: { m: "ok", z: true }, b: 1 });
    expect(jsonA).toBe(jsonB);

    const hashA = computeCaptureContentHash({
      contentText: "Hello",
      structuredData: { title: "Demo", selector: "#price" },
    });
    const hashB = computeCaptureContentHash({
      contentText: "Hello",
      structuredData: { selector: "#price", title: "Demo" },
    });
    expect(hashA).toBe(hashB);
    expect(hashA).toMatch(/^[a-f0-9]{64}$/);
  });

  it("validates NormalizedCaptureSchema shape", () => {
    const parsed = NormalizedCaptureSchema.parse({
      sourceType: "WEB_STATIC",
      capturedAt: "2026-11-26T08:00:00.000Z",
      contentText: "$49.00",
      structuredData: { httpStatus: 200 },
      numericObservation: null,
      contentHash: "a".repeat(64),
      sourceRevision: '"etag-1"',
      warnings: [],
    });
    expect(parsed.sourceType).toBe("WEB_STATIC");
  });
});
