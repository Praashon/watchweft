// SPDX-License-Identifier: Apache-2.0
import semver from "semver";

export type VersionScheme = "semver" | "integer";

export type VersionComparisonResult =
  | {
      comparable: true;
      comparison: -1 | 0 | 1;
      normalizedPrevious: string;
      normalizedCurrent: string;
    }
  | {
      comparable: false;
      reason: "VERSION_UNPARSEABLE";
    };

export function parseComparableVersion(raw: string, scheme: VersionScheme): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  if (scheme === "integer") {
    if (!/^\d+$/.test(trimmed)) {
      return null;
    }
    return BigInt(trimmed).toString();
  }

  const stripped = trimmed.startsWith("v") || trimmed.startsWith("V") ? trimmed.slice(1) : trimmed;
  // Support 2-segment numeric versions such as "1.10" vs "1.9" cleanly without lexicographic sorting.
  const normalizedTwoPart = /^\d+\.\d+$/.test(stripped) ? `${stripped}.0` : stripped;

  const valid = semver.valid(normalizedTwoPart, { loose: false });
  return valid;
}

export function compareVersions(
  previousRaw: string,
  currentRaw: string,
  scheme: VersionScheme = "semver",
): VersionComparisonResult {
  const prev = parseComparableVersion(previousRaw, scheme);
  const curr = parseComparableVersion(currentRaw, scheme);

  if (prev === null || curr === null) {
    return {
      comparable: false,
      reason: "VERSION_UNPARSEABLE",
    };
  }

  if (scheme === "integer") {
    const a = BigInt(curr);
    const b = BigInt(prev);
    const comparison: -1 | 0 | 1 = a > b ? 1 : a < b ? -1 : 0;
    return {
      comparable: true,
      comparison,
      normalizedPrevious: prev,
      normalizedCurrent: curr,
    };
  }

  const rawCmp = semver.compare(curr, prev);
  const comparison: -1 | 0 | 1 = rawCmp > 0 ? 1 : rawCmp < 0 ? -1 : 0;
  return {
    comparable: true,
    comparison,
    normalizedPrevious: prev,
    normalizedCurrent: curr,
  };
}
