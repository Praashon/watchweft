// SPDX-License-Identifier: Apache-2.0
export interface NormalizeTextOptions {
  caseInsensitive?: boolean;
}

const ZERO_WIDTH_PATTERN = /(?:\u200B|\u200C|\u200D|\u2060|\uFEFF)/g;

/**
 * Normalizes extracted text deterministically while preserving meaningful
 * punctuation, currency symbols, and case unless caseInsensitive is requested.
 */
export function normalizeText(input: string, options: NormalizeTextOptions = {}): string {
  let normalized = input.normalize("NFC");
  normalized = normalized.replace(ZERO_WIDTH_PATTERN, "");
  normalized = normalized.replace(/\r\n?/g, "\n");

  const lines = normalized
    .split("\n")
    .map((line) => line.replace(/[\t\f\v ]+/g, " ").trim())
    .filter((line) => line.length > 0);

  let joined = lines.join("\n").trim();
  if (options.caseInsensitive) {
    joined = joined.toLowerCase();
  }
  return joined;
}
