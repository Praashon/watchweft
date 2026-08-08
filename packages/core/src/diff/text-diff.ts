// SPDX-License-Identifier: Apache-2.0
import { diffLines } from "diff";

export interface TextDiffSegment {
  kind: "unchanged" | "added" | "removed";
  value: string;
  lineCount: number;
}

export interface TextDiffResult {
  segments: TextDiffSegment[];
  addedLines: number;
  removedLines: number;
  truncated: boolean;
  summary: string;
}

export function computeTextDiff(
  previousText: string,
  currentText: string,
  options: { maxSegments?: number } = {},
): TextDiffResult {
  const maxSegments = options.maxSegments ?? 250;
  const changes = diffLines(previousText, currentText);

  const segments: TextDiffSegment[] = [];
  let addedLines = 0;
  let removedLines = 0;
  let truncated = false;

  for (const part of changes) {
    const kind: TextDiffSegment["kind"] = part.added
      ? "added"
      : part.removed
        ? "removed"
        : "unchanged";
    const lineCount = part.count ?? part.value.split("\n").length;

    if (kind === "added") {
      addedLines += lineCount;
    } else if (kind === "removed") {
      removedLines += lineCount;
    }

    if (segments.length < maxSegments) {
      segments.push({
        kind,
        value: part.value,
        lineCount,
      });
    } else {
      truncated = true;
    }
  }

  const summary =
    addedLines === 0 && removedLines === 0
      ? "Structured metadata changed"
      : `+${addedLines} / -${removedLines} lines changed`;

  return {
    segments,
    addedLines,
    removedLines,
    truncated,
    summary,
  };
}
