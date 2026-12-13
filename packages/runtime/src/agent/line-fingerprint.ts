/**
 * Compact per-file fingerprint of a text's lines: one sorted 32-bit hash per
 * line. Two fingerprints compare as multisets, so "lines changed" is a
 * symmetric difference — a same-length rewrite counts, a net-zero edit does
 * not hide. Four bytes per line, no file content kept.
 */

export type LineFingerprint = Uint32Array;

/** What a written file looked like before the run: its length and its lines. */
export interface LineBaseline {
  lines: number;
  fingerprint: LineFingerprint;
}

export const EMPTY_LINE_BASELINE: LineBaseline = Object.freeze({
  lines: 0,
  fingerprint: new Uint32Array(0)
});

function hashLine(line: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < line.length; i++) {
    hash = Math.imul(hash ^ line.charCodeAt(i), 0x01000193);
  }
  return hash >>> 0;
}

/** Physical line count: an empty text has none, a trailing newline opens one more. */
export function countTextLines(content: string): number {
  return content.length === 0 ? 0 : content.split(/\r?\n/).length;
}

export function fingerprintLines(content: string): LineFingerprint {
  if (content.length === 0) return new Uint32Array(0);
  const lines = content.split(/\r?\n/);
  if (lines[lines.length - 1] === "") lines.pop();
  return Uint32Array.from(lines, hashLine).sort();
}

export function lineBaselineOf(content: string | null): LineBaseline {
  if (content === null) return EMPTY_LINE_BASELINE;
  return { lines: countTextLines(content), fingerprint: fingerprintLines(content) };
}

/**
 * The larger of lines removed and lines added between two fingerprints
 * (sorted-merge, O(n)): an edited line counts once, like a diff's changed
 * line, so line thresholds keep meaning "lines touched".
 */
export function changedLineCount(before: LineFingerprint, after: LineFingerprint): number {
  let i = 0;
  let j = 0;
  let removed = 0;
  let added = 0;
  while (i < before.length && j < after.length) {
    const a = before[i] as number;
    const b = after[j] as number;
    if (a === b) {
      i++;
      j++;
    } else if (a < b) {
      removed++;
      i++;
    } else {
      added++;
      j++;
    }
  }
  return Math.max(removed + (before.length - i), added + (after.length - j));
}
