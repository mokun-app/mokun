/**
 * The one reader of "this span of model text is quoted": fenced code and inline
 * code. Markup inside such a span is an example the model is showing, so every
 * pass that parses, detects or strips tool-call or channel markup runs on the
 * masked text and restores every string it takes from it.
 *
 * The mask swaps only the characters that can open markup, one for one. Quotes,
 * braces, backslashes and line breaks stay, so a call whose arguments were taken
 * for a quotation still parses to the same values once restored.
 *
 * Call blocks written outside code are opaque: a fence or backtick inside a
 * call's arguments quotes nothing. Their extents come from the owners of each
 * syntax: the dialect definitions, the foreign-family table and the ReAct reader.
 *
 * One exception: a fence that is the whole message and holds only calls is the
 * turn's action, wrapped by the model, and is read as the calls.
 */

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { closesFence, parseFence, type FenceLine } from "../../utils/markdown-plain-text.js";
import { REACT_CALL_BLOCK } from "../formatters/react-text-tool-markup.js";
import { allCallBlocks } from "./dialect-registry.js";
import type { CallBlock } from "./dialect-types.js";
import { FOREIGN_CALL_BLOCKS } from "./foreign-markup.js";

const CALL_BLOCKS: readonly CallBlock[] = [
  ...allCallBlocks(),
  ...FOREIGN_CALL_BLOCKS,
  REACT_CALL_BLOCK
];

/** A code run (group 1) or the opener of call block `n` (group `n + 2`). */
const NEXT_MARK = `(\`+|~{3,})|${CALL_BLOCKS.map((block) => `(${block.open})`).join("|")}`;
/** What may precede a fence on its line: indentation, quote marks, a list marker. */
const FENCE_PREFIX_RE = /^[ \t>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?$/;
/** Channel control tokens end an unclosed fence: the channel after it is not code. */
const CHANNEL_TOKEN_RE = /<\|channel\|?>|<channel\|>/i;

interface Span {
  start: number;
  end: number;
}

function lineEnd(text: string, from: number): number {
  const newline = text.indexOf("\n", from);
  return newline === -1 ? text.length : newline;
}

/** The line at `start` with indentation and quote marks removed. */
function bareLine(text: string, start: number): string {
  return text.slice(start, lineEnd(text, start)).replace(/^[ \t>]*/, "");
}

/** Where the fence's code ends; undefined when nothing closes it. */
function fenceEnd(text: string, openerEnd: number, fence: FenceLine): number | undefined {
  for (let at = openerEnd + 1; at < text.length; at = lineEnd(text, at) + 1) {
    const line = bareLine(text, at);
    if (closesFence(line, fence)) return lineEnd(text, at);
    const token = CHANNEL_TOKEN_RE.exec(line);
    if (token) return text.indexOf(token[0], at);
  }
  return undefined;
}

/** The end of the closing marker of `block` at or after `from`, -1 when there is none. */
function blockEnd(text: string, block: CallBlock, from: number): number {
  if (!block.close) return -1;
  const close = new RegExp(block.close, "gi");
  close.lastIndex = from;
  return close.exec(text) ? close.lastIndex : -1;
}

/** Whether the fence body starting at `from` is calls and nothing else to the end of the text. */
function holdsOnlyCalls(text: string, from: number, fence: FenceLine): boolean {
  const opener = new RegExp(CALL_BLOCKS.map((block) => `(${block.open})`).join("|"), "iy");
  const closer = new RegExp(CALL_BLOCKS.flatMap((block) => block.close ?? []).join("|"), "iy");
  const space = /\s*/y;
  let at = from;
  let calls = 0;
  for (;;) {
    space.lastIndex = at;
    space.exec(text);
    at = space.lastIndex;
    opener.lastIndex = at;
    const open = opener.exec(text);
    if (open) {
      const block = CALL_BLOCKS[open.slice(1).findIndex((group) => group !== undefined)]!;
      const end = blockEnd(text, block, opener.lastIndex);
      // A call still being written: nothing has closed the fence yet.
      if (end === -1) return (fenceEnd(text, at, fence) ?? text.length) === text.length;
      at = end;
      calls += 1;
      continue;
    }
    closer.lastIndex = at;
    if (!closer.exec(text)) break;
    at = closer.lastIndex;
  }
  const rest = text.slice(at).trim();
  return calls > 0 && (rest === "" || closesFence(rest, fence));
}

/** The end of the inline code span opened by the backtick run at `at`, on the same line. */
function inlineEnd(text: string, at: number, run: string): number {
  const end = lineEnd(text, at);
  const runs = /`+/g;
  runs.lastIndex = at + run.length;
  for (let next = runs.exec(text); next && next.index < end; next = runs.exec(text)) {
    if (next[0].length === run.length) return runs.lastIndex;
  }
  // Unpaired, but right before a marker: the span is still being written.
  const after = text[at + run.length];
  return after === "<" || after === "[" ? at + run.length + 1 : -1;
}

/** The code span a run of backticks or tildes opens; `"action"` for a fenced turn action. */
function codeSpanAt(
  text: string,
  at: number,
  run: string,
  openFenceQuotes: boolean
): Span | "action" | undefined {
  const lineStart = text.lastIndexOf("\n", at - 1) + 1;
  const opensLine = run.length >= 3 && FENCE_PREFIX_RE.test(text.slice(lineStart, at));
  const openerEnd = lineEnd(text, at);
  const fence = opensLine ? parseFence(text.slice(at, openerEnd)) : undefined;
  if (fence) {
    const wholeMessage = text.search(/\S/) >= lineStart;
    if (wholeMessage && holdsOnlyCalls(text, openerEnd + 1, fence)) return "action";
    const closed = fenceEnd(text, openerEnd, fence);
    if (closed === undefined && !openFenceQuotes) return undefined;
    return { start: lineStart, end: closed ?? text.length };
  }
  if (run[0] !== "`") return undefined;
  const end = inlineEnd(text, at, run);
  return end === -1 ? undefined : { start: at, end };
}

function quotedSpans(text: string, openFenceQuotes: boolean): Span[] {
  const spans: Span[] = [];
  const marks = new RegExp(NEXT_MARK, "gi");
  for (let mark = marks.exec(text); mark; mark = marks.exec(text)) {
    const run = mark[1];
    if (run === undefined) {
      const block = CALL_BLOCKS[mark.slice(2).findIndex((group) => group !== undefined)]!;
      const end = blockEnd(text, block, marks.lastIndex);
      if (end === -1) break;
      marks.lastIndex = end;
      continue;
    }
    const span = codeSpanAt(text, mark.index, run, openFenceQuotes);
    if (span === "action") break;
    if (!span) continue;
    spans.push(span);
    marks.lastIndex = span.end;
  }
  return spans;
}

/** Noncharacters stand in for the characters every markup marker starts with. */
const HIDDEN: Readonly<Record<string, string>> = { "<": "\uFDD0", "[": "\uFDD1", "｜": "\uFDD2" };
const SHOWN: Readonly<Record<string, string>> = { "\uFDD0": "<", "\uFDD1": "[", "\uFDD2": "｜" };
const MARKUP_CHAR_RE = /<|\[(?=\/?tools\]|TOOL_CALLS\]|\/?THINK\])|｜(?=DSML)/g;
const HIDDEN_CHAR_RE = /[\uFDD0-\uFDD2]/g;

export interface QuotedMask {
  /** The text with no markup marker left inside its quoted spans. */
  text: string;
  /** Puts the hidden characters back into any string derived from the masked text. */
  restore(derived: string): string;
  /** `restore` for the name and the serialized arguments, at any depth, of a call. */
  restoreCall(call: ProviderToolCall): ProviderToolCall;
}

function restore(derived: string): string {
  return derived.replace(HIDDEN_CHAR_RE, (hidden) => SHOWN[hidden]!);
}

function restoreCall(call: ProviderToolCall): ProviderToolCall {
  const { name, arguments: serialized } = call.function;
  return { ...call, function: { name: restore(name), arguments: restore(serialized) } };
}

/** A mask taken inside a masked pass: the outer mask restores, this one must not. */
const UNCHANGED = {
  restore: (derived: string) => derived,
  restoreCall: (call: ProviderToolCall) => call
};

/** Set while a synchronous pass reads masked text. */
let readingMasked = false;

/**
 * `openFenceQuotes: false` is for text that is not the answer's markdown (a
 * reasoning block): there a fence nothing closes quotes nothing.
 */
export function maskQuotedMarkup(
  text: string,
  { openFenceQuotes = true }: { openFenceQuotes?: boolean } = {}
): QuotedMask {
  if (readingMasked) return { text, ...UNCHANGED };
  // The mask's own characters mean nothing in model text and must not arrive with it.
  const source = text.replace(HIDDEN_CHAR_RE, "\uFFFD");
  const spans =
    source.includes("`") || source.includes("~~~") ? quotedSpans(source, openFenceQuotes) : [];
  let masked = "";
  let cursor = 0;
  for (const span of spans) {
    const quoted = source.slice(span.start, span.end);
    masked +=
      source.slice(cursor, span.start) + quoted.replace(MARKUP_CHAR_RE, (char) => HIDDEN[char]!);
    cursor = span.end;
  }
  return { text: masked + source.slice(cursor), restore, restoreCall };
}

/** Runs `pass` over masked text: a mask it takes itself leaves that text alone. */
export function readMasked<T>(pass: () => T): T {
  const outer = readingMasked;
  readingMasked = true;
  try {
    return pass();
  } finally {
    readingMasked = outer;
  }
}

/** `transform` applied to what `text` says outside quoted code. */
export function outsideQuotes(text: string, transform: (own: string) => string): string {
  const quoted = maskQuotedMarkup(text);
  return quoted.restore(readMasked(() => transform(quoted.text)));
}
