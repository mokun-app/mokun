/**
 * Splits growing streamed Markdown into settled blocks and one active tail, so
 * only the tail is re-parsed per frame (the rest renders as memoized blocks).
 * A split is taken only where parsing the pieces separately gives the same
 * elements as parsing the whole text:
 *
 * - a boundary sits at a blank line followed by an unindented line that is no
 *   list marker, heading or possible setext heading (a list may span blank
 *   lines; a section divider is decided by the block before it), or at an
 *   unindented fence opener (a fence interrupts whatever precedes it);
 * - syntax that reaches across blocks (footnotes, link reference definitions,
 *   HTML blocks that survive blank lines) ends the splitting for good: the
 *   block holding the first such line and everything after it is the tail.
 *   A definition also reopens the earliest settled block that spells its
 *   label, because that block may use it.
 *
 * Lists and tables are not cut: splitting a list changes its looseness, start
 * number and spacing, so a long one stays in the tail; `paintIntervalMs` bounds
 * what that costs.
 *
 * `settled.join("") + tail === text` always holds. `advanceStreamingBlocks`
 * continues a previous result when the text only grew, rescanning from the last
 * boundary, and returns the same `settled` array while no block settles.
 */

import { classifyCodeBlock, codeLanguage } from "../../ui/markdown/markdown-parser.js";

export interface StreamingBlocks {
  settled: string[];
  tail: string;
  /** The tail is an unclosed unindented code fence: paint it as plain code, parse it once closed. */
  tailIsOpenFence?: true;
}

const FOOTNOTE_REFERENCE = "[^";
const HTML_BLOCK_START = /^[\s>*+.)\d-]*<(?:!|\?|\/?(?:pre|script|style|textarea)\b)/i;
const LINK_DEFINITION = /^[\s>*+.)\d-]*\[([^\]\n]+)\]:/;
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})\s*$/;
const TOP_LEVEL_FENCE = /^(?:`{3,}|~{3,})(.*)$/;
const LIST_MARKER = /^(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/;
const SETEXT_UNDERLINE = /^ {0,3}(?:=+|-+)\s*$/;

interface Fence {
  char: string;
  length: number;
}

function fenceAfter(line: string, open: Fence | null): Fence | null {
  if (open) {
    const close = FENCE_CLOSE.exec(line);
    const run = close?.[1];
    return run && run[0] === open.char && run.length >= open.length ? null : open;
  }
  const match = FENCE_OPEN.exec(line);
  const run = match?.[1];
  if (!run || (run[0] === "`" && (match?.[2] ?? "").includes("`"))) return null;
  return { char: run[0]!, length: run.length };
}

/** The info string of an unindented fence opener, or null when the line opens none. */
function topLevelFenceInfo(line: string): string | null {
  const match = TOP_LEVEL_FENCE.exec(line);
  return match && fenceAfter(line, null) ? (match[1] ?? "") : null;
}

/**
 * A line that may open a new top-level block without changing how its
 * neighbours parse. `lines` carry no line terminator.
 */
function startsIndependentBlock(lines: readonly string[], index: number): boolean {
  const line = lines[index]!;
  const last = lines.length - 1;
  if (index >= last || /^[\s]/.test(line) || line.startsWith("#") || LIST_MARKER.test(line)) {
    return false;
  }
  // The line after is still growing (or absent): it may turn this one into a heading.
  const next = lines[index + 1]!;
  if (index + 1 === last && (next === "" || SETEXT_UNDERLINE.test(next))) return false;
  // Any underline in the paragraph that follows makes it a (multi-line) heading.
  for (let at = index + 1; at <= last && lines[at]!.trim() !== ""; at += 1) {
    if (SETEXT_UNDERLINE.test(lines[at]!)) return false;
  }
  return true;
}

function linesFrom(text: string, from: number): { raw: string[]; lines: string[] } {
  const raw = text.slice(from).split("\n");
  return { raw, lines: raw.map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line)) };
}

/** Whether the first line is still a boundary now that more text follows it. */
function holdsBoundary(lines: readonly string[]): boolean {
  return topLevelFenceInfo(lines[0]!) !== null || startsIndependentBlock(lines, 0);
}

function normalizeSpelling(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

/** Index of the first settled block that spells `[label]`, or -1. */
function firstBlockUsing(settled: readonly string[], label: string): number {
  const key = normalizeSpelling(label);
  if (key.includes("\\")) return 0;
  return settled.findIndex(
    (block) => block.includes("[") && normalizeSpelling(block).includes(`[${key}]`)
  );
}

/** Plain-fence rendering applies to code fences only; diagrams, math and HTML keep their own path. */
function isPlainFenceInfo(info: string): boolean {
  const word = info.trim().split(/\s+/)[0] ?? "";
  return classifyCodeBlock(word ? codeLanguage(`language-${word}`) : null) === "code";
}

interface Scan {
  text: string;
  blockStart: number;
  /** Offset of the first cross-block construct: no boundary is taken after its line. */
  stopAt: number | null;
  /** Definition labels already matched against the settled blocks. */
  labels: ReadonlySet<string>;
}

const scans = new WeakMap<StreamingBlocks, Scan>();
const NO_LABELS: ReadonlySet<string> = new Set();

/**
 * Splits `text`, continuing `previous` (the result for an earlier, shorter
 * prefix of the same stream) from its last boundary instead of from the start.
 */
export function advanceStreamingBlocks(
  previous: StreamingBlocks | null,
  text: string
): StreamingBlocks {
  const scan = previous ? scans.get(previous) : undefined;
  const resumed = previous && scan && text.startsWith(scan.text) ? { previous, scan } : null;
  let settled: string[] = resumed ? resumed.previous.settled : [];
  let owned = false;
  const own = (): string[] => {
    if (!owned) settled = settled.slice();
    owned = true;
    return settled;
  };
  let blockStart = resumed?.scan.blockStart ?? 0;
  let stopAt = resumed?.scan.stopAt ?? null;
  let labels = resumed?.scan.labels ?? NO_LABELS;

  // The block opened last can still turn into the middle of a setext heading.
  let view = linesFrom(text, blockStart);
  while (settled.length > 0 && !holdsBoundary(view.lines)) {
    const dropped = own().pop()!;
    blockStart -= dropped.length;
    view = linesFrom(text, blockStart);
  }

  const { raw, lines } = view;
  const last = lines.length - 1;
  let stoppedHere = false;
  let offset = blockStart;
  let fence: Fence | null = null;
  let fenceOpening: { at: number; info: string | null; complete: boolean } | null = null;
  let afterBlank = false;
  for (let index = 0; index <= last; index += 1) {
    const line = lines[index]!;
    const lineStart = offset;
    offset += raw[index]!.length + 1;
    if (!fence && line.trim() === "") {
      afterBlank = true;
      continue;
    }
    if (!fence && (stopAt === null || lineStart <= stopAt) && lineStart > blockStart) {
      const opensFence = index < last && topLevelFenceInfo(line) !== null;
      if (opensFence || (afterBlank && startsIndependentBlock(lines, index))) {
        own().push(text.slice(blockStart, lineStart));
        blockStart = lineStart;
      }
    }
    afterBlank = false;
    if (!fence) {
      const definition = LINK_DEFINITION.exec(line);
      const label = definition?.[1];
      if (label !== undefined && !labels.has(label)) {
        labels = new Set(labels).add(label);
        const reopened = firstBlockUsing(settled, label);
        if (reopened >= 0) {
          const dropped = own().splice(reopened);
          blockStart -= dropped.reduce((sum, block) => sum + block.length, 0);
          stopAt = Math.min(stopAt ?? blockStart, blockStart);
        }
      }
      if (definition || line.includes(FOOTNOTE_REFERENCE) || HTML_BLOCK_START.test(line)) {
        stoppedHere = true;
        // A partial last line may stop matching (`<pre` → `<prefix`); a definition cannot.
        if (definition || index < last) stopAt = Math.min(stopAt ?? lineStart, lineStart);
      }
    }
    const next = fenceAfter(line, fence);
    if (!fence && next)
      fenceOpening = { at: lineStart, info: topLevelFenceInfo(line), complete: index < last };
    fence = next;
  }

  const result: StreamingBlocks = { settled, tail: text.slice(blockStart) };
  const info = fenceOpening?.info;
  if (
    fence &&
    !stoppedHere &&
    fenceOpening?.at === blockStart &&
    info !== null &&
    info !== undefined &&
    fenceOpening.complete &&
    isPlainFenceInfo(info)
  ) {
    result.tailIsOpenFence = true;
  }
  scans.set(result, { text, blockStart, stopAt, labels });
  return result;
}

export function splitStreamingBlocks(text: string): StreamingBlocks {
  return advanceStreamingBlocks(null, text);
}

/** Language word and code of an unclosed unindented fence (`tailIsOpenFence`). */
export function openFenceParts(tail: string): { language: string; code: string } {
  const newline = tail.indexOf("\n");
  const head = (newline < 0 ? tail : tail.slice(0, newline)).replace(/\r$/, "");
  const language = (topLevelFenceInfo(head) ?? "").trim().split(/\s+/)[0] ?? "";
  const rest = newline < 0 ? "" : tail.slice(newline + 1);
  return { language, code: rest.replace(/(?:\r\n|\n|\r)$/, "") };
}

/**
 * Paint interval by the size of the tail that is re-parsed per paint. Parsing
 * and committing mixed Markdown cost 2.3-2.8 ms per 1 000 characters in the
 * jsdom micro-benchmark (5-50 kB, `remark-parse` + `remark-gfm` alone 1.2 ms;
 * a 20 kB table 81 ms, super-linear), an upper bound for the WebView. A paint
 * should take at most a quarter of its interval: 8 ms at 33 ms is about 3 000
 * characters, 16 ms at 66 ms about 6 000; beyond that the interval stays at
 * 100 ms, the slowest cadence that still reads as continuous text.
 * @provenance measured
 */
const SMALL_TAIL_CHARS = 3_000;
/** @provenance measured */
const MEDIUM_TAIL_CHARS = 6_000;
/** @provenance design */
const PAINT_INTERVALS_MS = [33, 66, 100] as const;

export function paintIntervalMs(blocks: StreamingBlocks): number {
  // An open fence costs a text-node update, not a parse.
  const size = blocks.tailIsOpenFence ? 0 : blocks.tail.length;
  if (size <= SMALL_TAIL_CHARS) return PAINT_INTERVALS_MS[0];
  return size <= MEDIUM_TAIL_CHARS ? PAINT_INTERVALS_MS[1] : PAINT_INTERVALS_MS[2];
}
