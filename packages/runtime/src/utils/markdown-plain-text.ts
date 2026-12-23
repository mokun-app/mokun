/**
 * Markdown → plain text for channels that carry no markup (a `mailto:` body).
 * Markers are punctuation, so one projection serves every language; only the
 * intra-word rule asks which letters are written with spaces
 * (`isUnspacedScriptWord`). Plain text, tables and code content pass through
 * verbatim; line breaks are kept. With `speakable` the projection is what a
 * listener should hear (speech plane): code, tables, images, HTML, rules and
 * URLs are dropped, links keep only their text, list / quote / heading
 * markers vanish.
 */

import { isUnspacedScriptWord } from "./text-segmentation.js";
import { trimTrailing } from "./char-trim.js";

/** Private-use brackets around a stash index; the input is scrubbed of them first. */
const STASH_OPEN = "\uE000";
const STASH_CLOSE = "\uE001";
const STASH_RE = /\uE000(\d+)\uE001/gu;
const SENTINEL_RE = /[\uE000\uE001]/gu;

/** A code span opens at the first backtick of its run only (an escaped one before it is no part of the run). */
const CODE_OR_ESCAPE_RE = /\\([!-/:-@[-`{-~])|(?<!(?<!\\)`)(`+)(?!`)([\s\S]*?[^`])\2(?!`)/gu;
const LINK_RE =
  /(!?)\[((?:[^[\]\n]|\[[^[\]\n]*\])*)\]\(\s*(?:<([^<>\n]*)>|([^\s()<>]*(?:\([^\s()]*\)[^\s()<>]*)*))(?:\s+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?\s*\)/gu;
const AUTOLINK_RE = /<([A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]+)>/gu;
const BARE_URL_RE = /https?:\/\/\S*[^\s.,;:!?)'"*_~\]]/gu;

const FENCE_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/u;
const HEADING_MARK_RE = /^( {0,3})#{1,6}(?=[ \t]|$)/u;
const RULE_RE = /^ {0,3}([*_-])(?:[ \t]*\1){2,}[ \t]*$/u;
const SETEXT_RE = /^ {0,3}(?:=+|-{2,})[ \t]*$/u;
const QUOTE_PREFIX_RE = /^(?:[ \t]*>)*[ \t]*/u;
const BULLET_RE = /^([*+])[ \t]+(?=\S)/u;
const LIST_OR_QUOTE_RE = /^[ \t]*(?:>|[-*+][ \t]|\d+[.)][ \t])/u;
const LIST_MARKER_RE = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+/u;
const INDENTED_CODE_RE = /^(?: {4}|\t)/u;
const HTML_TAG_RE = /<\/?[A-Za-z][^<>\n]*>|<!--[\s\S]*?-->/gu;
const OPEN_TAG_TAIL_RE = /<[A-Za-z/!][^<>]*$/u;
const LINK_DEFINITION_RE = /^ {0,3}\[[^\]\n]+\]:[ \t]*\S/u;

export interface MarkdownPlainTextOptions {
  /** Project for the ear: see the module comment. */
  speakable?: boolean;
}

interface Stash {
  entries: string[];
  put(value: string): string;
}

function newStash(): Stash {
  const entries: string[] = [];
  return {
    entries,
    put(value) {
      entries.push(value);
      return `${STASH_OPEN}${entries.length - 1}${STASH_CLOSE}`;
    }
  };
}

function restore(text: string, stash: Stash): string {
  return text.replace(STASH_RE, (_match, index: string) =>
    restore(stash.entries[Number(index)] ?? "", stash)
  );
}

function lastChar(text: string): string {
  return Array.from(text.slice(-2)).at(-1) ?? "";
}

function firstChar(text: string): string {
  return Array.from(text.slice(0, 2))[0] ?? "";
}

/** A letter or digit of a script written with spaces: `_` / `*` between two of them is not emphasis. */
function isSpacedWordChar(char: string): boolean {
  return char !== "" && /[\p{L}\p{N}]/u.test(char) && !isUnspacedScriptWord(char);
}

function isBlank(char: string): boolean {
  return char === "" || /\s/u.test(char);
}

/** Emphasis delimiters: doubles may sit inside a word, `_` / `*` / `__` may not. */
const EMPHASIS_DELIMITERS: ReadonlyArray<{ mark: string; intraWord: boolean }> = [
  { mark: "**", intraWord: true },
  { mark: "~~", intraWord: true },
  { mark: "__", intraWord: false },
  { mark: "*", intraWord: false },
  { mark: "_", intraWord: false }
];

function opensAt(text: string, at: number, mark: string, intraWord: boolean): boolean {
  if (!text.startsWith(mark, at)) return false;
  const next = firstChar(text.slice(at + mark.length));
  if (isBlank(next) || (mark.length === 1 && next === mark)) return false;
  const prev = lastChar(text.slice(0, at));
  if (mark.length === 1 && prev === mark) return false;
  return intraWord || !isSpacedWordChar(prev);
}

function closesAt(text: string, at: number, mark: string, intraWord: boolean): boolean {
  if (!text.startsWith(mark, at)) return false;
  const prev = lastChar(text.slice(0, at));
  if (isBlank(prev) || (mark.length === 1 && prev === mark)) return false;
  const next = firstChar(text.slice(at + mark.length));
  if (mark.length === 1 && next === mark) return false;
  return intraWord || !isSpacedWordChar(next);
}

function stripEmphasis(text: string, mark: string, intraWord: boolean): string {
  let out = "";
  let at = 0;
  let closable = true;
  while (at < text.length) {
    if (closable && opensAt(text, at, mark, intraWord)) {
      let close = at + mark.length + 1;
      while (close < text.length && !closesAt(text, close, mark, intraWord)) close++;
      if (close < text.length) {
        out += text.slice(at + mark.length, close);
        at = close + mark.length;
        continue;
      }
      // A closer depends only on its own position, so no later opener finds one either.
      closable = false;
    }
    out += text[at];
    at++;
  }
  return out;
}

function linkReplacement(stash: Stash, speakable: boolean) {
  return (
    _match: string,
    bang: string,
    label: string,
    angleUrl: string | undefined,
    plainUrl: string | undefined
  ): string => {
    const url = (angleUrl ?? plainUrl ?? "").trim();
    const text = label.trim();
    if (speakable) return bang === "" && text !== url ? text : "";
    if (url === "") return text;
    const target = stash.put(url);
    if (text === "" || (bang === "" && text === url)) return target;
    return `${text} (${target})`;
  };
}

/** One line of running text: links, autolinks, code spans, escapes and emphasis resolved. */
function inlineToPlain(source: string, speakable: boolean): string {
  const stash = newStash();
  let text = source
    .replace(SENTINEL_RE, "")
    .replace(CODE_OR_ESCAPE_RE, (_match, escaped: string | undefined, _ticks, code: string) => {
      if (escaped !== undefined) return stash.put(escaped);
      const trimmed = /^ .*[^ ].* $/u.test(code) ? code.slice(1, -1) : code;
      return stash.put(trimmed);
    })
    .replace(LINK_RE, linkReplacement(stash, speakable))
    .replace(AUTOLINK_RE, (_match, url: string) => (speakable ? "" : stash.put(url)))
    .replace(BARE_URL_RE, (url) => (speakable ? "" : stash.put(url)));
  if (speakable) text = text.replace(HTML_TAG_RE, "").replace(OPEN_TAG_TAIL_RE, "");
  for (const { mark, intraWord } of EMPHASIS_DELIMITERS) {
    text = stripEmphasis(text, mark, intraWord);
  }
  text = speakable ? text.replace(/[ \t]{2,}/gu, " ") : text;
  return restore(text, stash);
}

function bulletToDash(rest: string): string {
  return rest.replace(BULLET_RE, "- ");
}

/** Prefix (quote marks, indentation, list marker) is kept; only the running text is projected. */
function proseLineToPlain(line: string, speakable: boolean): string {
  if (speakable) {
    const quote = QUOTE_PREFIX_RE.exec(line)?.[0] ?? "";
    const rest = line.slice(quote.length);
    return inlineToPlain(rest.slice(LIST_MARKER_RE.exec(rest)?.[0].length ?? 0), true).trim();
  }
  const prefix = QUOTE_PREFIX_RE.exec(line)?.[0] ?? "";
  const rest = bulletToDash(line.slice(prefix.length));
  const marker = /^(?:-|\d+[.)])[ \t]+/u.exec(rest)?.[0] ?? "";
  return prefix + marker + inlineToPlain(rest.slice(marker.length), false);
}

function headingToPlain(line: string, speakable: boolean): string | undefined {
  const mark = HEADING_MARK_RE.exec(line);
  if (!mark) return undefined;
  // The optional closing marks (`# Title ##`) are no part of the title.
  const marked = trimTrailing(line.slice(mark[0].length), " \t").replace(/(?<=[ \t])#+$/u, "");
  const title = trimTrailing(marked, " \t").replace(/^[ \t]+/u, "");
  return (speakable ? "" : mark[1]) + inlineToPlain(title, speakable);
}

export interface FenceLine {
  mark: string;
  length: number;
  info: string;
}

export function parseFence(line: string): FenceLine | undefined {
  const match = FENCE_RE.exec(line);
  const run = match?.[1];
  if (match === null || run === undefined) return undefined;
  const info = (match[2] ?? "").trim();
  // A backtick fence's info string has no backtick: that line is inline code.
  if (run.startsWith("`") && info.includes("`")) return undefined;
  return { mark: run.slice(0, 1), length: run.length, info };
}

/** Whether `line` closes `fence` (same mark, at least as long, no info string). */
export function closesFence(line: string, fence: FenceLine): boolean {
  const closing = parseFence(line);
  return (
    closing !== undefined &&
    closing.mark === fence.mark &&
    closing.length >= fence.length &&
    closing.info === ""
  );
}

interface ProjectorState {
  fence: FenceLine | undefined;
  afterParagraph: boolean;
  /** The previous line was blank (or the text starts here): an indented line may open code. */
  blockStart: boolean;
  /** The block being read is a list or quote, whose indented lines continue it. */
  inList: boolean;
  /** The previous text line belonged to an indented code block. */
  indentedCode: boolean;
}

/** Line-by-line Markdown projection; `clone()` forks the block state for a look-ahead. */
export interface MarkdownLineProjector {
  /** Projected line, or `undefined` when the line contributes nothing (fence marker, dropped block). */
  push(raw: string): string | undefined;
  clone(): MarkdownLineProjector;
}

function dropsLine(line: string, state: ProjectorState): boolean {
  if (line.trimStart().startsWith("|") || RULE_RE.test(line) || LINK_DEFINITION_RE.test(line)) {
    return true;
  }
  return (state.blockStart || state.indentedCode) && !state.inList && INDENTED_CODE_RE.test(line);
}

function projectLine(raw: string, state: ProjectorState, speakable: boolean): string | undefined {
  if (state.fence) {
    const closed = closesFence(raw, state.fence);
    if (closed) state.fence = undefined;
    return closed || speakable ? undefined : raw;
  }
  const opening = parseFence(raw);
  if (opening) {
    state.fence = opening;
    state.afterParagraph = false;
    state.blockStart = false;
    return undefined;
  }
  const line = trimTrailing(raw, " \t");
  if (state.afterParagraph && SETEXT_RE.test(line)) {
    state.afterParagraph = false;
    return undefined;
  }
  const heading = headingToPlain(line, speakable);
  const isRule = RULE_RE.test(line);
  const isTable = line.trimStart().startsWith("|");
  const dropped = speakable && heading === undefined && dropsLine(line, state);
  const isList = LIST_OR_QUOTE_RE.test(line);
  state.afterParagraph = heading === undefined && !isRule && !isTable && line !== "" && !isList;
  if (line !== "") state.indentedCode = dropped && INDENTED_CODE_RE.test(line);
  if (line !== "") state.inList = isList || (state.inList && /^\s/u.test(line));
  state.blockStart = line === "";
  if (dropped) return undefined;
  if (heading !== undefined) return heading;
  if (isRule || isTable) return line;
  return proseLineToPlain(line, speakable);
}

export function createMarkdownLineProjector(
  options: MarkdownPlainTextOptions = {},
  from: ProjectorState = {
    fence: undefined,
    afterParagraph: false,
    blockStart: true,
    inList: false,
    indentedCode: false
  }
): MarkdownLineProjector {
  const state = { ...from };
  const speakable = options.speakable === true;
  return {
    push: (raw) => projectLine(raw, state, speakable),
    clone: () => createMarkdownLineProjector(options, state)
  };
}

/**
 * Plain-text projection of Markdown `source`: emphasis, code and heading markers
 * dropped, `[text](url)` → `text (url)`, fence lines removed with their code kept
 * verbatim, `*` / `+` bullets → `- `, tables and plain text untouched.
 */
export function markdownToPlainText(
  source: string,
  options: MarkdownPlainTextOptions = {}
): string {
  const projector = createMarkdownLineProjector(options);
  const out: string[] = [];
  for (const raw of source.split(/\r\n?|\n/u)) {
    const line = projector.push(raw);
    if (line !== undefined) out.push(line);
  }
  return out.join("\n");
}
