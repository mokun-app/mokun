import { fileLines } from "../workspace-write/diff.js";
import { extractIndentationBlockRange, type IndentationParams } from "./extractors.js";
import { readRangeFast, readRangeStreaming } from "./readers.js";
import { FAST_PATH_MAX_SIZE, readDisplayText } from "./text-source.js";

/**
 * The read window is a fixed contract: the tool schema states it ("Defaults to 800 lines …
 * 50 KB"), and the schema is byte-stable prefix, so it does not follow the live window —
 * the history plane scales what is kept of the result. Keep in sync with
 * presentation/read-line-range.ts DEFAULT_READ_LINE_LIMIT.
 * @provenance contract
 */
export const DEFAULT_LINE_LIMIT = 800;
// @provenance contract
export const MAX_BYTES = 50 * 1024;
const MAX_BYTES_LABEL = "50 KB";
/**
 * Lines streamed around the anchor of an indentation read in a file too large to hold.
 * @provenance design
 */
const STREAM_WINDOW_LINES = 800;
// @provenance design
const STREAM_LINES_BEFORE_ANCHOR = 200;

/** What a read returns before line numbers and notices are applied. */
export interface ReadWindow {
  content: string;
  /** 1-based number of the first returned line. */
  displayOffset: number;
  lineCount: number;
  totalLines: number;
  /** False when the reader stopped at its window: `totalLines` is then a lower bound. */
  totalLinesExact: boolean;
  truncatedByBytes: boolean;
  /** An indentation block longer than the line limit. */
  truncatedByLines: boolean;
  truncatedLongLines: boolean;
  decodedAs?: string;
  /** Set for an indentation read: the 1-based anchor line. */
  indentationAnchor?: number;
}

export async function readSliceWindow(
  absPath: string,
  size: number,
  offset: number,
  limit: number
): Promise<ReadWindow> {
  let decodedAs: string | undefined;
  let range;
  if (size < FAST_PATH_MAX_SIZE) {
    const display = await readDisplayText(absPath);
    decodedAs = display.encoding;
    range = readRangeFast(display.text, offset - 1, limit, MAX_BYTES);
  } else {
    range = await readRangeStreaming(absPath, offset - 1, limit, MAX_BYTES);
  }
  return {
    content: range.content,
    displayOffset: offset,
    lineCount: range.lineCount,
    totalLines: range.totalLines,
    totalLinesExact: range.totalLinesExact,
    truncatedByBytes: range.truncatedByBytes,
    truncatedByLines: false,
    truncatedLongLines: range.truncatedLongLines === true,
    ...(decodedAs ? { decodedAs } : {})
  };
}

/**
 * Indentation mode uses absolute file line numbers — never extract from a
 * default 1..800 window (that silently ignores anchor_line past line 800). A
 * file too large to hold streams a window around the anchor instead. The block
 * is capped like any other read, by `limit` lines and the byte budget.
 */
export async function readIndentationWindow(
  absPath: string,
  size: number,
  indentation: IndentationParams,
  limit: number
): Promise<ReadWindow> {
  let raw: string;
  let windowStart = 0;
  let totalLines: number;
  let totalLinesExact = true;
  let decodedAs: string | undefined;
  if (size < FAST_PATH_MAX_SIZE) {
    const display = await readDisplayText(absPath);
    raw = display.text;
    decodedAs = display.encoding;
    totalLines = fileLines(raw).length;
  } else {
    windowStart = Math.max(0, indentation.anchorLine - 1 - STREAM_LINES_BEFORE_ANCHOR);
    const streamed = await readRangeStreaming(absPath, windowStart, STREAM_WINDOW_LINES, MAX_BYTES);
    raw = `${streamed.content}\n`;
    totalLines = streamed.totalLines;
    totalLinesExact = streamed.totalLinesExact;
  }
  const block = extractIndentationBlockRange(
    raw,
    indentation.anchorLine - windowStart,
    indentation
  );
  const capped = readRangeFast(`${block.content}\n`, 0, limit, MAX_BYTES);
  return {
    content: capped.content,
    displayOffset: windowStart + block.startLine,
    lineCount: capped.lineCount,
    totalLines,
    totalLinesExact,
    truncatedByBytes: capped.truncatedByBytes,
    truncatedByLines:
      !capped.truncatedByBytes && capped.lineCount < block.content.split("\n").length,
    truncatedLongLines: capped.truncatedLongLines === true,
    ...(decodedAs ? { decodedAs } : {}),
    indentationAnchor: indentation.anchorLine
  };
}

/** A slice stopped at its line limit with more of the file behind it. */
export function stoppedAtLimit(window: ReadWindow, limit: number): boolean {
  if (window.indentationAnchor !== undefined || window.lineCount < limit) return false;
  const last = window.displayOffset + window.lineCount - 1;
  return !window.totalLinesExact || last < window.totalLines;
}

/** The trailing note: what was shown, whether more exists, and the call that continues. */
export function readNotice(window: ReadWindow, limit: number): string {
  const first = window.displayOffset;
  const last = first + Math.max(window.lineCount, 1) - 1;
  const total = window.totalLinesExact ? ` of ${window.totalLines} total lines` : "";
  const isBlock = window.indentationAnchor !== undefined;
  const next = `${isBlock ? 'mode="slice" ' : ""}offset=${last + 1}`;
  let notice: string;
  if (window.truncatedByBytes) {
    notice = `(Output capped at ${MAX_BYTES_LABEL}. Showing lines ${first}-${last}. Use ${next} to continue.)`;
  } else if (isBlock) {
    notice = `(Indentation block around line ${window.indentationAnchor}; showing ${first}-${last}${total}.${
      window.truncatedByLines
        ? ` The block is longer than the ${limit}-line limit; use ${next} to continue.`
        : ""
    })`;
  } else if (stoppedAtLimit(window, limit)) {
    notice = `(Showing lines ${first}-${last}${total}. Use ${next} to continue.)`;
  } else {
    notice = `(End of file - total ${window.totalLines} lines)`;
  }
  if (window.decodedAs) notice += `\n(Decoded as ${window.decodedAs}: the file is not UTF-8.)`;
  if (window.truncatedLongLines) {
    notice +=
      "\n(Some long lines were clipped for display only — disk content is unchanged. Do not paste clipped lines into workspace_replace.)";
  }
  return `\n\n${notice}`;
}
