/**
 * What a replace attempt tells the model: miss diagnosis with a pasteable
 * `suggested_old_string`, a whitespace-revealing preview, and the numbered
 * region a tolerant match actually changed.
 */

export function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let from = 0;
  while (from <= haystack.length) {
    const idx = haystack.indexOf(needle, from);
    if (idx < 0) break;
    count++;
    from = idx + Math.max(needle.length, 1);
  }
  return count;
}

/** 1-based start line of each non-overlapping occurrence (same walk as `countOccurrences`). */
export function occurrenceLineNumbers(haystack: string, needle: string): number[] {
  if (!needle) return [];
  const lines: number[] = [];
  let from = 0;
  let line = 1;
  let scanned = 0;
  while (from <= haystack.length) {
    const idx = haystack.indexOf(needle, from);
    if (idx < 0) break;
    for (let i = scanned; i < idx; i++) if (haystack.charCodeAt(i) === 10) line++;
    scanned = idx;
    lines.push(line);
    from = idx + Math.max(needle.length, 1);
  }
  return lines;
}

/**
 * Visible whitespace for diagnostics (tabs vs spaces look identical otherwise).
 * Uses middle-dot / right-arrow so local models can see the mismatch class.
 */
export function revealWhitespace(s: string): string {
  return s.replace(/\t/g, "→").replace(/ /g, "·");
}

export function leadingWs(line: string): string {
  const m = line.match(/^[ \t]*/);
  return m?.[0] ?? "";
}

export function splitLinesKeepLast(text: string): string[] {
  return text.split("\n");
}

/**
 * Start indices where every needle line matches the file after trim()
 * (shared by LineTrimReplacer and miss diagnosis).
 */
export function findLineTrimWindows(content: string, oldText: string): number[] {
  const oldLines = splitLinesKeepLast(oldText);
  if (oldLines.length === 0) return [];
  if (oldLines.every((l) => l.trim() === "")) return [];

  const contentLines = splitLinesKeepLast(content);
  const needle = oldLines.map((l) => l.trimEnd());
  const matches: number[] = [];

  for (let i = 0; i <= contentLines.length - needle.length; i++) {
    let ok = true;
    for (let j = 0; j < needle.length; j++) {
      const fileLine = contentLines[i + j] ?? "";
      const want = needle[j] ?? "";
      if (fileLine.trim() !== want.trim()) {
        ok = false;
        break;
      }
    }
    if (ok) matches.push(i);
  }
  return matches;
}

/**
 * Unique near-window suggestion when the cascade already failed: first-line
 * substring/equality hit, or a unique trimmed core. Returns exact file bytes.
 */
export function findSuggestedOldString(
  content: string,
  oldText: string
): { suggestedOldString: string; startLine: number; kind: string } | null {
  const oldLines = splitLinesKeepLast(oldText);
  const contentLines = splitLinesKeepLast(content);
  if (oldLines.length === 0) return null;

  const trimWindows = findLineTrimWindows(content, oldText);
  if (trimWindows.length === 1) {
    const start = trimWindows[0]!;
    return {
      suggestedOldString: contentLines.slice(start, start + oldLines.length).join("\n"),
      startLine: start + 1,
      kind: "line-trim-window"
    };
  }

  const first = (oldLines[0] ?? "").trim();
  if (!first) return null;

  const firstHits: number[] = [];
  for (let i = 0; i < contentLines.length; i++) {
    const trimmed = contentLines[i]?.trim() ?? "";
    if (trimmed === first || trimmed.includes(first)) firstHits.push(i);
  }

  if (firstHits.length === 1) {
    const start = firstHits[0]!;
    const end = Math.min(contentLines.length, start + Math.max(oldLines.length, 1));
    const fileLine = contentLines[start] ?? "";
    const kind =
      fileLine.trim() === first ? "first-line-equal-window" : "first-line-substring-window";
    return {
      suggestedOldString: contentLines.slice(start, end).join("\n"),
      startLine: start + 1,
      kind
    };
  }

  const frag = oldText.trim();
  if (frag.length >= 12) {
    const n = countOccurrences(content, frag);
    if (n === 1) {
      const idx = content.indexOf(frag);
      const before = content.slice(0, idx);
      const startLine = before.split("\n").length;
      return { suggestedOldString: frag, startLine, kind: "unique-trimmed-core" };
    }
  }

  return null;
}

const EDITED_REGION_CONTEXT_LINES = 3;
const EDITED_REGION_MAX_LINES = 24;

export function describeEditedRegion(
  before: string,
  after: string
): { startLine: number; text: string } | null {
  if (before === after) return null;
  const a = before.split("\n");
  const b = after.split("\n");
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tailA = a.length - 1;
  let tailB = b.length - 1;
  while (tailA >= head && tailB >= head && a[tailA] === b[tailB]) {
    tailA--;
    tailB--;
  }
  const start = Math.max(0, head - EDITED_REGION_CONTEXT_LINES);
  const end = Math.min(b.length - 1, Math.max(tailB, head) + EDITED_REGION_CONTEXT_LINES);
  const slice = b.slice(start, end + 1);
  const shown = slice.slice(0, EDITED_REGION_MAX_LINES);
  const lines = shown.map((line, i) => `${start + i + 1}| ${line}`);
  if (slice.length > shown.length) {
    lines.push(`… ${slice.length - shown.length} more changed lines`);
  }
  return { startLine: start + 1, text: lines.join("\n") };
}

/** Where a needle that matched on its first line stops matching the file (1-based lines, whitespace revealed). */
export interface MissMismatch {
  needle_line: number;
  file_line: number;
  needle_text: string;
  file_text: string;
}

/**
 * Lines listed when the first needle line loosely matches several file lines.
 * @provenance cap
 */
const LOOSE_HIT_LINES_LISTED = 12;

/** First needle line that is not trim-equal to the file line at the same offset from `start`. */
function firstDivergingLine(
  fileLines: readonly string[],
  needleLines: readonly string[],
  start: number
): MissMismatch | null {
  for (let j = 0; j < needleLines.length; j++) {
    const want = needleLines[j] ?? "";
    const have = fileLines[start + j];
    if (have !== undefined && have.trim() === want.trim()) continue;
    return {
      needle_line: j + 1,
      file_line: start + j + 1,
      needle_text: revealWhitespace(want),
      file_text: have === undefined ? "(end of file)" : revealWhitespace(have)
    };
  }
  return null;
}

type MissDiagnosis = {
  diagnosis: string;
  suggestedOldString?: string;
  mismatch?: MissMismatch;
};

/** The needle's first line is on exactly one file line (`hit`): say where the block parts from it. */
function diagnoseSingleHit(
  lines: readonly string[],
  oldText: string,
  hit: number,
  suggestion: ReturnType<typeof findSuggestedOldString>
): MissDiagnosis {
  const line = lines[hit] ?? "";
  const want = oldText.split("\n")[0] ?? "";
  const start = (suggestion?.startLine ?? hit + 1) - 1;
  const mismatch = firstDivergingLine(lines, oldText.split("\n"), start);
  const wantWs = leadingWs(want);
  const haveWs = leadingWs(line);
  // Name only what differs: an indent comparison of two equal indents sends
  // the model hunting for whitespace when the block's content moved on.
  const indent =
    wantWs !== haveWs
      ? `Its leading whitespace differs: "${revealWhitespace(wantWs)}" vs file "${revealWhitespace(haveWs)}". `
      : "";
  const divergence = mismatch
    ? `The block diverges at old_string line ${mismatch.needle_line} = file line ${mismatch.file_line} (see mismatch): the file there no longer reads as your old_string. `
    : suggestion?.kind === "first-line-substring-window"
      ? "The first line is only part of the file line; old_string lines must match whole file lines. "
      : "";
  return {
    diagnosis:
      `old_string not found as an exact block; its first line matches file line ${hit + 1}. ` +
      indent +
      divergence +
      (suggestion
        ? "NEXT: paste suggested_old_string (the file's current bytes for this window) as old_string, or re-read that region, then retry."
        : "NEXT: copy the exact bytes of the file lines from the line named above into old_string and retry."),
    ...(suggestion ? { suggestedOldString: suggestion.suggestedOldString } : {}),
    ...(mismatch ? { mismatch } : {})
  };
}

function diagnoseLooseHits(trimmedHits: readonly number[]): MissDiagnosis {
  const listed = trimmedHits
    .slice(0, LOOSE_HIT_LINES_LISTED)
    .map((i) => i + 1)
    .join(", ");
  const more =
    trimmedHits.length > LOOSE_HIT_LINES_LISTED
      ? `, … (+${trimmedHits.length - LOOSE_HIT_LINES_LISTED})`
      : "";
  return {
    diagnosis:
      `old_string not found exactly; ${trimmedHits.length} lines loosely match the first line (lines ${listed}${more}). ` +
      "Enlarge old_string with the lines around one of them so it is unique, then retry."
  };
}

export function diagnoseMiss(content: string, oldText: string): MissDiagnosis {
  const first = oldText.trim().split("\n")[0]?.trim() ?? "";
  if (!first) {
    return { diagnosis: "old_string not found (empty/whitespace-only needle)." };
  }

  const suggestion = findSuggestedOldString(content, oldText);
  const lines = content.split("\n");
  const trimmedHits: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]?.trim().includes(first) || lines[i]?.trim() === first) trimmedHits.push(i);
  }

  if (trimmedHits.length === 1)
    return diagnoseSingleHit(lines, oldText, trimmedHits[0]!, suggestion);
  if (trimmedHits.length > 1) return diagnoseLooseHits(trimmedHits);

  const frag = oldText.trim();
  if (frag.length >= 12) {
    const n = countOccurrences(content, frag);
    if (n > 1) {
      return {
        diagnosis:
          `old_string not found with its surrounding whitespace; the trimmed core appears ${n} times. ` +
          "Enlarge old_string until the core is unique, then retry."
      };
    }
    if (n === 1 && suggestion) {
      return {
        diagnosis:
          "old_string not found with its surrounding whitespace, but a unique trimmed core is in the file. " +
          "NEXT: paste suggested_old_string below as old_string and retry.",
        suggestedOldString: suggestion.suggestedOldString
      };
    }
  }

  return {
    diagnosis:
      "old_string not found in the file: its first line appears nowhere. NEXT: do one targeted read of the exact block you will paste into old_string — a different first line or path may be the cause — then retry with those bytes."
  };
}

/** Numbered lines around the first needle line's hit; "" when that line is not in the file (unrelated bytes mislead). */
export function buildFailurePreview(content: string, oldText: string): string {
  const lines = content.split("\n");
  const firstQueryLine = oldText.trim().split("\n")[0]?.trim() ?? "";
  const hitIdx = firstQueryLine
    ? lines.findIndex((l) => l.includes(firstQueryLine.slice(0, 40)))
    : -1;
  if (hitIdx < 0) return "";
  const from = Math.max(0, hitIdx - 2);
  return lines
    .slice(from, hitIdx + 6)
    .map((l, i) => `${from + i + 1}| ${revealWhitespace(l)}`)
    .join("\n");
}
