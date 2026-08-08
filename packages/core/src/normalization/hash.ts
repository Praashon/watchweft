// SPDX-License-Identifier: Apache-2.0
import crypto from "node:crypto";

function sortCanonicalValue(value: unknown): unknown {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => sortCanonicalValue(item));
  }
  if (typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    const keys = Object.keys(value).sort();
    for (const key of keys) {
      const entry = (value as Record<string, unknown>)[key];
      if (entry !== undefined) {
        sorted[key] = sortCanonicalValue(entry);
      }
    }
    return sorted;
  }
  return String(value);
}

export function canonicalJsonStringify(value: unknown): string {
  return JSON.stringify(sortCanonicalValue(value));
}

export function sha256Hex(input: string): string {
  return crypto.createHash("sha256").update(input, "utf8").digest("hex");
}

export function computeCaptureContentHash(input: {
  contentText: string;
  structuredData: Record<string, unknown>;
}): string {
  const canonicalPayload = canonicalJsonStringify({
    contentText: input.contentText,
    structuredData: input.structuredData,
  });
  return sha256Hex(canonicalPayload);
}
