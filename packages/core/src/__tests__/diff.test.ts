// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { computeTextDiff } from "../index.js";

describe("@watchweft/core text diff renderer", () => {
  it("computes line-level added, removed, and unchanged segments", () => {
    const diff = computeTextDiff(
      "Line 1\nPrice: USD 83.00\nIn stock",
      "Line 1\nPrice: USD 79.00\nIn stock",
    );
    expect(diff.addedLines).toBe(1);
    expect(diff.removedLines).toBe(1);
    expect(diff.truncated).toBe(false);
    expect(diff.segments.some((s) => s.kind === "removed" && s.value.includes("83.00"))).toBe(true);
    expect(diff.segments.some((s) => s.kind === "added" && s.value.includes("79.00"))).toBe(true);
  });

  it("bounds segment count cleanly for large diffs", () => {
    const prev = Array.from({ length: 120 }, (_, i) =>
      i % 2 === 0 ? `same-${i}` : `old-${i}`,
    ).join("\n");
    const next = Array.from({ length: 120 }, (_, i) =>
      i % 2 === 0 ? `same-${i}` : `new-${i}`,
    ).join("\n");
    const diff = computeTextDiff(prev, next, { maxSegments: 10 });
    expect(diff.truncated).toBe(true);
    expect(diff.segments.length).toBeLessThanOrEqual(10);
  });
});
