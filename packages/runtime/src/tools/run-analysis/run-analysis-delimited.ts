/**
 * Delimited-table loaders for run_analysis — CSV/TSV → rows/columns.
 *
 * Covers the practical CSV dialect class: comma/semicolon/tab/pipe, quoted
 * multiline fields, preamble metadata, Excel SEP=, BOM/encoding (via text
 * prep), duplicate headers, and headerless numeric tables. Extend this plane —
 * do not mint a second CSV stack.
 */

import { runSteps, StepPacer, type CooperativeSteps } from "../../utils/cooperative-slice.js";
import { numericCore } from "../../utils/text-utils.js";
import { normalizeDelimitedText } from "../../utils/run-analysis-delimited-text.js";

const DELIMITER_CANDIDATES = [",", ";", "\t", "|"] as const;

/**
 * Characters read between two pause points of a split; a character costs about 25 ns, so a step stays near 6 ms.
 * @provenance measured
 */
const SPLIT_STEP_CHARS = 262_144;

/** Split text into rows/cells with RFC-4180-ish quote handling (no header logic). */
export function* splitDelimitedLinesSteps(
  text: string,
  delimiter: string
): CooperativeSteps<string[][]> {
  const pace = new StepPacer(SPLIT_STEP_CHARS);
  const lines: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    if (pace.due(i)) yield;
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.some((c) => c.length > 0)) lines.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((c) => c.length > 0)) lines.push(row);
  return lines;
}

export function splitDelimitedLines(text: string, delimiter: string): string[][] {
  return runSteps(splitDelimitedLinesSteps(text, delimiter));
}

/** Count delimiter occurrences outside quotes (sniff sample only). */
function countUnquotedDelimiter(line: string, delimiter: string): number {
  let count = 0;
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (!inQuotes && ch === delimiter) count++;
  }
  return count;
}

function modeWidth(widths: number[]): number {
  const counts = new Map<number, number>();
  let best = 0;
  let bestN = -1;
  for (const w of widths) {
    const n = (counts.get(w) ?? 0) + 1;
    counts.set(w, n);
    if (n > bestN || (n === bestN && w > best)) {
      bestN = n;
      best = w;
    }
  }
  return best;
}

/**
 * Prefer the delimiter that yields the most stable multi-column table in the
 * leading sample. `.tsv` callers should pass `"\t"` and skip sniffing.
 */
export function sniffDelimitedDelimiter(text: string): string {
  const sample = text.slice(0, 64_000);
  const rawLines = sample
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0)
    .slice(0, 40);
  if (rawLines.length === 0) return ",";

  let best: string = ",";
  let bestScore = -1;
  for (const delimiter of DELIMITER_CANDIDATES) {
    const parsed = splitDelimitedLines(rawLines.join("\n"), delimiter);
    if (parsed.length === 0) continue;
    const widths = parsed.map((r) => r.length);
    // Score on multi-column rows only so metadata preambles do not drown the table.
    const multi = widths.filter((w) => w >= 2);
    if (multi.length < 2) continue;
    const mode = modeWidth(multi);
    if (mode < 2) continue;
    const stable = widths.filter((w) => w === mode).length;
    if (stable < 2) continue;
    let totalSeps = 0;
    for (const line of rawLines) totalSeps += countUnquotedDelimiter(line, delimiter);
    // Prefer wider stable tables (semicolon bank CSVs) over comma-splitting decimals.
    const score = mode * 1_000_000 + stable * 1_000 + totalSeps;
    if (score > bestScore) {
      bestScore = score;
      best = delimiter;
    }
  }
  return best;
}

/** Make duplicate headers addressable (e.g. two "Währung" columns in bank CSV). */
export function uniquifyColumnNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((raw, i) => {
    const base = raw.trim() || `col${i + 1}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}_${n}`;
  });
}

function widthsCompatible(rowWidth: number, headerWidth: number): boolean {
  // Allow a missing trailing cell; do not merge a narrow preamble into a wider table.
  return rowWidth === headerWidth || rowWidth === headerWidth - 1;
}

/**
 * Header = first row of the longest trailing-ish stable-width block (≥2 cols).
 * Skips metadata preambles without product-specific labels: bank exports often
 * put key/value pairs above a wider transaction table.
 */
export function findDelimitedHeaderIndex(lines: string[][]): number {
  if (lines.length === 0) return 0;

  let bestStart = 0;
  let bestLen = 0;
  let bestWidth = 0;

  let i = 0;
  while (i < lines.length) {
    const width = lines[i]!.length;
    if (width < 2) {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < lines.length && widthsCompatible(lines[j]!.length, width)) j++;
    const len = j - i;
    if (len > bestLen || (len === bestLen && i >= bestStart && width >= bestWidth)) {
      bestLen = len;
      bestStart = i;
      bestWidth = width;
    }
    i = j;
  }
  return bestStart;
}

/** True when a cell looks like one figure (any digits, currency, grouping — `numericCore`). */
function looksNumericCell(raw: string): boolean {
  const core = numericCore(raw)?.text;
  if (!core) return false;
  if (/^[+-]?\d{1,3}([.,]\d{3})*([.,]\d+)?$/.test(core)) return true;
  if (/^[+-]?\d+([.,]\d+)?([eE][+-]?\d+)?$/.test(core)) return true;
  return false;
}

/**
 * Headerless tables (all-numeric first row) get synthetic col1..colN so analysis
 * code still receives a keyed `rows` array.
 */
export function looksLikeHeaderlessDataRow(cells: string[]): boolean {
  if (cells.length < 2) return false;
  const nonEmpty = cells.filter((c) => c.trim().length > 0);
  if (nonEmpty.length < 2) return false;
  return nonEmpty.every(looksNumericCell);
}

function rowsFromHeader(
  lines: string[][],
  headerIndex: number,
  options: { allowHeaderless?: boolean } = {}
): { rows: Array<Record<string, string>>; columns: string[]; headerIndex: number } {
  if (lines.length === 0) return { rows: [], columns: [], headerIndex: 0 };
  const headerLine = lines[headerIndex] ?? lines[0]!;
  const headerless =
    options.allowHeaderless !== false &&
    looksLikeHeaderlessDataRow(headerLine) &&
    lines.length > headerIndex + 1 &&
    widthsCompatible(lines[headerIndex + 1]!.length, headerLine.length);

  if (headerless) {
    const columns = uniquifyColumnNames(headerLine.map((_, i) => `col${i + 1}`));
    const rows = lines.slice(headerIndex).map((cells) => {
      const obj: Record<string, string> = {};
      columns.forEach((col, i) => {
        obj[col] = cells[i] ?? "";
      });
      return obj;
    });
    return { rows, columns, headerIndex };
  }

  const columns = uniquifyColumnNames(headerLine.map((c) => c.trim() || ""));
  const rows = lines.slice(headerIndex + 1).map((cells) => {
    const obj: Record<string, string> = {};
    columns.forEach((col, i) => {
      obj[col] = cells[i] ?? "";
    });
    return obj;
  });
  return { rows, columns, headerIndex };
}

export interface ParseDelimitedAutoResult {
  rows: Array<Record<string, string>>;
  columns: string[];
  delimiter: string;
  headerIndex: number;
}

/**
 * Parse a delimited table with text normalization, delimiter sniff (optional),
 * preamble-aware header detection, and headerless fallback.
 */
export function parseDelimitedAuto(
  text: string,
  options: { delimiter?: string } = {}
): ParseDelimitedAutoResult {
  const normalized = normalizeDelimitedText(text);
  const delimiter =
    options.delimiter ?? normalized.forcedDelimiter ?? sniffDelimitedDelimiter(normalized.text);
  const body = normalized.text;
  const blocks = body.split(/\r?\n[ \t]*\r?\n+/);

  let best: { lines: string[][]; headerIndex: number; score: number } | null = null;
  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    const lines = splitDelimitedLines(trimmed, delimiter);
    if (lines.length < 2) continue;
    const headerIndex = findDelimitedHeaderIndex(lines);
    const table = lines.slice(headerIndex);
    const width = table[0]?.length ?? 0;
    if (width < 2) continue;
    const stable = table.filter((l) => widthsCompatible(l.length, width)).length;
    // Width dominates length so a short real table beats a longer key/value preamble.
    const score = width * 100_000 + stable * 10;
    if (!best || score > best.score) {
      best = { lines, headerIndex, score };
    }
  }

  if (best) {
    const parsed = rowsFromHeader(best.lines, best.headerIndex);
    return {
      rows: parsed.rows,
      columns: parsed.columns,
      delimiter,
      headerIndex: parsed.headerIndex
    };
  }

  const lines = splitDelimitedLines(body, delimiter);
  const headerIndex = findDelimitedHeaderIndex(lines);
  const parsed = rowsFromHeader(lines, headerIndex);
  return { rows: parsed.rows, columns: parsed.columns, delimiter, headerIndex: parsed.headerIndex };
}
