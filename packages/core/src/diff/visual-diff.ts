// SPDX-License-Identifier: Apache-2.0
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";
import { z } from "zod";

export const VisualMaskRegionSchema = z.object({
  x: z.number().int().min(0).max(20000),
  y: z.number().int().min(0).max(20000),
  width: z.number().int().min(1).max(20000),
  height: z.number().int().min(1).max(20000),
});

export type VisualMaskRegion = z.infer<typeof VisualMaskRegionSchema>;

export const VisualDiffResultSchema = z.object({
  diffPercent: z.number().min(0).max(100),
  changedPixels: z.number().int().min(0),
  totalPixels: z.number().int().min(1),
  width: z.number().int().min(1),
  height: z.number().int().min(1),
  maskedRegionsApplied: z.number().int().min(0),
  diffPngBase64: z.string().optional(),
});

export type VisualDiffResult = z.infer<typeof VisualDiffResultSchema>;

export interface ComparePngOptions {
  maskRegions?: VisualMaskRegion[];
  threshold?: number;
  includeDiffPng?: boolean;
}

function applyMaskRegions(
  rgba: Uint8Array,
  width: number,
  height: number,
  maskRegions: VisualMaskRegion[],
): void {
  for (const region of maskRegions) {
    const startX = Math.max(0, Math.min(width, region.x));
    const endX = Math.max(0, Math.min(width, region.x + region.width));
    const startY = Math.max(0, Math.min(height, region.y));
    const endY = Math.max(0, Math.min(height, region.y + region.height));

    for (let y = startY; y < endY; y += 1) {
      for (let x = startX; x < endX; x += 1) {
        const idx = (y * width + x) * 4;
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 255;
      }
    }
  }
}

export function comparePngBuffers(
  previousPng: Buffer,
  currentPng: Buffer,
  options: ComparePngOptions = {},
): VisualDiffResult {
  const prev = PNG.sync.read(previousPng);
  const curr = PNG.sync.read(currentPng);

  const width = Math.max(prev.width, curr.width);
  const height = Math.max(prev.height, curr.height);
  if (width <= 0 || height <= 0) {
    throw new Error("PNG images must have positive dimensions");
  }

  const totalPixels = width * height;
  const buf1 = new Uint8Array(totalPixels * 4);
  const buf2 = new Uint8Array(totalPixels * 4);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dstIdx = (y * width + x) * 4;
      const inPrev = x < prev.width && y < prev.height;
      const inCurr = x < curr.width && y < curr.height;

      if (inPrev) {
        const srcIdx = (y * prev.width + x) * 4;
        buf1[dstIdx] = prev.data[srcIdx] ?? 0;
        buf1[dstIdx + 1] = prev.data[srcIdx + 1] ?? 0;
        buf1[dstIdx + 2] = prev.data[srcIdx + 2] ?? 0;
        buf1[dstIdx + 3] = prev.data[srcIdx + 3] ?? 255;
      }

      if (inCurr) {
        const srcIdx = (y * curr.width + x) * 4;
        buf2[dstIdx] = curr.data[srcIdx] ?? 0;
        buf2[dstIdx + 1] = curr.data[srcIdx + 1] ?? 0;
        buf2[dstIdx + 2] = curr.data[srcIdx + 2] ?? 0;
        buf2[dstIdx + 3] = curr.data[srcIdx + 3] ?? 255;
      }

      // Guarantee dimension changes register as pixel differences outside masked regions.
      if (inPrev && !inCurr) {
        buf2[dstIdx] = (buf1[dstIdx] ?? 0) > 127 ? 0 : 255;
        buf2[dstIdx + 1] = (buf1[dstIdx + 1] ?? 0) > 127 ? 0 : 255;
        buf2[dstIdx + 2] = (buf1[dstIdx + 2] ?? 0) > 127 ? 0 : 255;
        buf2[dstIdx + 3] = 255;
      } else if (!inPrev && inCurr) {
        buf1[dstIdx] = (buf2[dstIdx] ?? 0) > 127 ? 0 : 255;
        buf1[dstIdx + 1] = (buf2[dstIdx + 1] ?? 0) > 127 ? 0 : 255;
        buf1[dstIdx + 2] = (buf2[dstIdx + 2] ?? 0) > 127 ? 0 : 255;
        buf1[dstIdx + 3] = 255;
      }
    }
  }

  const maskRegions = z.array(VisualMaskRegionSchema).parse(options.maskRegions ?? []);
  if (maskRegions.length > 0) {
    applyMaskRegions(buf1, width, height, maskRegions);
    applyMaskRegions(buf2, width, height, maskRegions);
  }

  const diffPng = options.includeDiffPng ? new PNG({ width, height }) : null;
  const changedPixels = pixelmatch(buf1, buf2, diffPng ? diffPng.data : undefined, width, height, {
    threshold: options.threshold ?? 0.1,
  });

  const diffPercent = Number(((changedPixels / totalPixels) * 100).toFixed(2));
  const diffPngBase64 = diffPng ? PNG.sync.write(diffPng).toString("base64") : undefined;

  return VisualDiffResultSchema.parse({
    diffPercent,
    changedPixels,
    totalPixels,
    width,
    height,
    maskedRegionsApplied: maskRegions.length,
    ...(diffPngBase64 ? { diffPngBase64 } : {}),
  });
}
