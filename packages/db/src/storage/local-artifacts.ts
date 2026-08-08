// SPDX-License-Identifier: Apache-2.0
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { comparePngBuffers, type VisualMaskRegion } from "@watchweft/core";
import { and, desc, eq } from "drizzle-orm";
import type { WatchWeftDb } from "../client.js";
import { snapshots } from "../schema/snapshots.js";

const ASSET_KEY_RE = /^[a-f0-9]{64}\.png$/;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_PNG_ARTIFACT_BYTES = 15 * 1024 * 1024;

export interface PreparedVisualArtifacts {
  sanitizedStructuredData: Record<string, unknown>;
  assetKey: string | null;
  visualDiffScore: string | null;
  visualDiffPayload: {
    diffPercent: number;
    changedPixels: number;
    totalPixels: number;
    assetKey?: string;
  } | null;
}

export function isValidAssetKey(assetKey: string): boolean {
  return ASSET_KEY_RE.test(assetKey);
}

export function resolveArtifactRoot(customDir?: string): string {
  const configured = customDir ?? process.env.ARTIFACTS_DIR;
  if (configured && configured.trim().length > 0) {
    return path.resolve(configured.trim());
  }
  return path.resolve(process.cwd(), ".watchweft-artifacts");
}

function assertPngBuffer(pngBuffer: Buffer): void {
  if (pngBuffer.length < PNG_SIGNATURE.length) {
    throw new Error("Artifact buffer is smaller than PNG signature");
  }
  if (pngBuffer.length > MAX_PNG_ARTIFACT_BYTES) {
    throw new Error("PNG artifact exceeds maximum allowed byte size");
  }
  if (!pngBuffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    throw new Error("Invalid PNG magic bytes on artifact buffer");
  }
}

function resolveSafeArtifactPath(assetKey: string, customRootDir?: string): string {
  if (!isValidAssetKey(assetKey)) {
    throw new Error("Invalid artifact asset key format");
  }
  const root = resolveArtifactRoot(customRootDir);
  const resolved = path.resolve(root, assetKey);
  if (!resolved.startsWith(`${root}${path.sep}`)) {
    throw new Error("Artifact path escapes configured storage root");
  }
  return resolved;
}

export async function savePngArtifact(pngBuffer: Buffer, customRootDir?: string): Promise<string> {
  assertPngBuffer(pngBuffer);
  const digest = crypto.createHash("sha256").update(pngBuffer).digest("hex");
  const assetKey = `${digest}.png`;
  const targetPath = resolveSafeArtifactPath(assetKey, customRootDir);
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.writeFile(/*turbopackIgnore: true*/ targetPath, pngBuffer);
  return assetKey;
}

export async function readPngArtifact(
  assetKey: string,
  customRootDir?: string,
): Promise<Buffer | null> {
  if (!isValidAssetKey(assetKey)) {
    return null;
  }
  const targetPath = resolveSafeArtifactPath(assetKey, customRootDir);
  try {
    return await fs.readFile(/*turbopackIgnore: true*/ targetPath);
  } catch (error: unknown) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: unknown }).code === "ENOENT"
    ) {
      return null;
    }
    throw error;
  }
}

export async function prepareVisualCaptureArtifacts(
  db: WatchWeftDb,
  params: {
    monitorId: string;
    ownerId: string;
    visualMaskRegions: VisualMaskRegion[];
    structuredData: Record<string, unknown>;
    customRootDir?: string;
  },
): Promise<PreparedVisualArtifacts> {
  const rawScreenshot = params.structuredData.screenshotPngBase64;
  if (typeof rawScreenshot !== "string" || rawScreenshot.trim().length === 0) {
    return {
      sanitizedStructuredData: params.structuredData,
      assetKey: null,
      visualDiffScore: null,
      visualDiffPayload: null,
    };
  }

  const sanitizedStructuredData = { ...params.structuredData };
  delete sanitizedStructuredData.screenshotPngBase64;

  const pngBuffer = Buffer.from(rawScreenshot.trim(), "base64");
  const assetKey = await savePngArtifact(pngBuffer, params.customRootDir);

  const previousSnapshots = await db
    .select({
      assetKey: snapshots.assetKey,
    })
    .from(snapshots)
    .where(and(eq(snapshots.monitorId, params.monitorId), eq(snapshots.ownerId, params.ownerId)))
    .orderBy(desc(snapshots.capturedAt), desc(snapshots.id))
    .limit(1);

  const previousAssetKey = previousSnapshots[0]?.assetKey ?? null;
  if (!previousAssetKey) {
    return {
      sanitizedStructuredData,
      assetKey,
      visualDiffScore: null,
      visualDiffPayload: null,
    };
  }

  const previousPng = await readPngArtifact(previousAssetKey, params.customRootDir);
  if (!previousPng) {
    return {
      sanitizedStructuredData,
      assetKey,
      visualDiffScore: null,
      visualDiffPayload: null,
    };
  }

  const comparison = comparePngBuffers(previousPng, pngBuffer, {
    maskRegions: params.visualMaskRegions,
    includeDiffPng: true,
  });

  let diffAssetKey: string | undefined;
  if (comparison.diffPngBase64) {
    diffAssetKey = await savePngArtifact(
      Buffer.from(comparison.diffPngBase64, "base64"),
      params.customRootDir,
    );
  }

  return {
    sanitizedStructuredData,
    assetKey,
    visualDiffScore: comparison.diffPercent.toFixed(2),
    visualDiffPayload: {
      diffPercent: comparison.diffPercent,
      changedPixels: comparison.changedPixels,
      totalPixels: comparison.totalPixels,
      ...(diffAssetKey ? { assetKey: diffAssetKey } : {}),
    },
  };
}
