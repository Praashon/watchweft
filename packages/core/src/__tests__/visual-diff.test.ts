// SPDX-License-Identifier: Apache-2.0
import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";
import { comparePngBuffers } from "../index.js";

function createSolidPng(
  width: number,
  height: number,
  rgba: [number, number, number, number],
  paintRect?: {
    x: number;
    y: number;
    width: number;
    height: number;
    rgba: [number, number, number, number];
  },
): Buffer {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const inRect =
        paintRect &&
        x >= paintRect.x &&
        x < paintRect.x + paintRect.width &&
        y >= paintRect.y &&
        y < paintRect.y + paintRect.height;
      const color = inRect && paintRect ? paintRect.rgba : rgba;
      png.data[idx] = color[0];
      png.data[idx + 1] = color[1];
      png.data[idx + 2] = color[2];
      png.data[idx + 3] = color[3];
    }
  }
  return PNG.sync.write(png);
}

describe("comparePngBuffers", () => {
  it("reports zero differences for identical PNG buffers", () => {
    const a = createSolidPng(20, 20, [255, 255, 255, 255]);
    const b = createSolidPng(20, 20, [255, 255, 255, 255]);

    const result = comparePngBuffers(a, b);
    expect(result.changedPixels).toBe(0);
    expect(result.diffPercent).toBe(0);
    expect(result.totalPixels).toBe(400);
    expect(result.maskedRegionsApplied).toBe(0);
  });

  it("detects unmasked pixel edits and emits diff PNG output when requested", () => {
    const prev = createSolidPng(20, 20, [255, 255, 255, 255]);
    const curr = createSolidPng(20, 20, [255, 255, 255, 255], {
      x: 2,
      y: 2,
      width: 5,
      height: 5,
      rgba: [200, 30, 30, 255],
    });

    const result = comparePngBuffers(prev, curr, { includeDiffPng: true });
    expect(result.changedPixels).toBeGreaterThanOrEqual(25);
    expect(result.diffPercent).toBeGreaterThan(0);
    expect(result.diffPngBase64).toBeTruthy();

    const decodedDiff = PNG.sync.read(Buffer.from(result.diffPngBase64!, "base64"));
    expect(decodedDiff.width).toBe(20);
    expect(decodedDiff.height).toBe(20);
  });

  it("suppresses differences inside configured mask regions", () => {
    const prev = createSolidPng(20, 20, [255, 255, 255, 255]);
    const curr = createSolidPng(20, 20, [255, 255, 255, 255], {
      x: 4,
      y: 4,
      width: 6,
      height: 6,
      rgba: [10, 20, 30, 255],
    });

    const result = comparePngBuffers(prev, curr, {
      maskRegions: [{ x: 4, y: 4, width: 6, height: 6 }],
    });

    expect(result.maskedRegionsApplied).toBe(1);
    expect(result.changedPixels).toBe(0);
    expect(result.diffPercent).toBe(0);
  });

  it("handles mismatched dimensions deterministically without crashing", () => {
    const prev = createSolidPng(10, 10, [255, 255, 255, 255]);
    const curr = createSolidPng(10, 12, [255, 255, 255, 255]);

    const result = comparePngBuffers(prev, curr);
    expect(result.width).toBe(10);
    expect(result.height).toBe(12);
    expect(result.totalPixels).toBe(120);
    expect(result.changedPixels).toBe(20);
    expect(result.diffPercent).toBeCloseTo(16.67, 1);
  });
});
