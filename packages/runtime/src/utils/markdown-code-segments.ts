/**
 * Markdown split into what is prose and what is not, for rewrites of answer
 * text. The one place that decides it: fenced and indented code, inline code
 * spans, math, raw HTML, links, images, autolinks, reference definitions and
 * backslash escapes. Block rules follow `utils/markdown-plain-text.ts`.
 */

import { closesFence, parseFence } from "./markdown-plain-text.js";

type Kind = "prose" | "code" | "opaque";

interface Piece {
  text: string;
  kind: Kind;
}

export interface MarkdownSegment {
  text: string;
  isCode: boolean;
}

const CODE_SPAN = "(?<!`)(?<ticks>`+)(?!`)[\\s\\S]*?(?<!`)\\k<ticks>(?!`)";
const LINK_LABEL = "(?:\\\\.|[^\\[\\]\\\\]|\\[(?:\\\\.|[^\\[\\]\\\\])*\\])*";
const LINK_TITLE = "(?:\"[^\"]*\"|'[^']*'|\\([^()]*\\))";
/** Leftmost match wins; the whole token is the first capture group. */
const INLINE_RE = new RegExp(
  `(${[
    "\\\\\\([\\s\\S]*?\\\\\\)",
    "\\\\\\[[\\s\\S]*?\\\\\\]",
    "\\\\[!-/:-@\\[-`{-~]",
    CODE_SPAN,
    "\\$\\$[\\s\\S]*?\\$\\$",
    // `$…$`, not two amounts of money: no space inside the signs, no digit after.
    "\\$(?![\\s$])(?:\\\\.|[^$\\\\\\n])*?(?<![\\s\\\\])\\$(?![\\d$])",
    "<!--[\\s\\S]*?-->",
    "<(?<tag>a|pre|code|script|style)\\b[^<>]*>[\\s\\S]*?</\\k<tag>\\s*>",
    "<\\/?[A-Za-z][^<>]*>",
    `!?\\[${LINK_LABEL}\\]\\(\\s*(?:<[^<>\\n]*>|(?:[^()\\s]|\\([^()\\s]*\\))*)(?:\\s+${LINK_TITLE})?\\s*\\)`
  ].join("|")})`
);
const CODE_SPAN_RE = new RegExp(`(${CODE_SPAN})`);
const QUOTE_RE = /^(?: {0,3}> ?)+/;
const LIST_MARKER_RE = /^\s*(?:[-*+]|\d{1,9}[.)])\s+/;
const HEADING_RE = /^#{1,6}(?:\s|$)/;
const DEFINITION_RE = new RegExp(
  `^ {0,3}\\[[^\\]\\n]+\\]:[ \\t]*(?:<[^<>]*>|\\S+)(?:[ \\t]+${LINK_TITLE})?\\s*$`
);
const RAW_HTML_RE = /^<(pre|script|style)\b/i;
/** A line opening with a tag or comment: raw HTML up to the next blank line. */
const HTML_BLOCK_RE = /^(?:<!--|<\/?[A-Za-z][\w-]*(?=[\s/>]|$))/;

interface BlockState {
  /** The open multi-line block: its kind and the line that ends it. */
  open: { kind: Kind; ends: (trimmed: string) => boolean } | undefined;
  /** An indented line here would open code: after a blank line, a heading or code. */
  mayIndent: boolean;
  inList: boolean;
}

/** A fence, display math or HTML block starting on this line. */
function openedBlock(trimmed: string, state: BlockState): Kind | undefined {
  const body = trimmed.replace(LIST_MARKER_RE, "");
  const fence = parseFence(body);
  if (fence) {
    state.open = { kind: "code", ends: (line) => closesFence(line, fence) };
    return "code";
  }
  const mathEnd = body === "\\[" ? "\\]" : body.startsWith("$$") ? "$$" : undefined;
  if (mathEnd && !(body.length > 4 && body.endsWith(mathEnd))) {
    state.open = { kind: "opaque", ends: (line) => line.endsWith(mathEnd) };
    return "opaque";
  }
  const raw = RAW_HTML_RE.exec(body)?.[1];
  if (raw) {
    const closing = `</${raw.toLowerCase()}`;
    const ends = (line: string) => line.toLowerCase().includes(closing);
    if (!ends(body)) state.open = { kind: "opaque", ends };
    return "opaque";
  }
  if (!HTML_BLOCK_RE.test(body)) return undefined;
  state.open = { kind: "opaque", ends: (line) => line === "" };
  return "opaque";
}

/** What one line is, as far as whole lines can tell; `prose` still has inline tokens. */
function lineKind(line: string, state: BlockState): Kind {
  const bare = line.replace(QUOTE_RE, "");
  const trimmed = bare.trim();
  if (state.open) {
    const { kind, ends } = state.open;
    if (ends(trimmed)) state.open = undefined;
    return kind;
  }
  if (!trimmed) {
    state.mayIndent = true;
    return "prose";
  }
  const indented = state.inList ? /^(?: {8}|\t\t)/ : /^(?: {4}|\t)/;
  if (state.mayIndent && indented.test(bare)) return "code";
  state.mayIndent = HEADING_RE.test(trimmed);
  state.inList = LIST_MARKER_RE.test(bare) || (state.inList && /^\s/.test(bare));
  return openedBlock(trimmed, state) ?? (DEFINITION_RE.test(bare) ? "opaque" : "prose");
}

function inlinePieces(chunk: string): Piece[] {
  // Three capture groups per split: the token, its backtick run, its tag name.
  return chunk.split(new RegExp(INLINE_RE, "g")).flatMap((text, index): Piece[] => {
    if (!text || index % 4 > 1) return [];
    const kind = index % 4 === 0 ? "prose" : text.startsWith("`") ? "code" : "opaque";
    return [{ text, kind }];
  });
}

/** The pieces of `text` in order; joined they are `text` again. */
function pieces(text: string): Piece[] {
  const out: Piece[] = [];
  const state: BlockState = { open: undefined, mayIndent: true, inList: false };
  let prose = "";
  const flush = () => {
    out.push(...inlinePieces(prose));
    prose = "";
  };
  for (const line of text.split(/(?<=\n)/)) {
    const kind = lineKind(line, state);
    if (kind !== "prose") {
      flush();
      out.push({ text: line, kind });
      continue;
    }
    prose += line;
    // Inline tokens never reach across a blank line.
    if (!line.trim()) flush();
  }
  flush();
  return out;
}

/** Code and not-code, in order; links and math count as not-code here. */
export function markdownSegments(text: string): MarkdownSegment[] {
  const segments: MarkdownSegment[] = [];
  const add = (part: string, isCode: boolean) => {
    const last = segments.at(-1);
    if (!part) return;
    if (last && last.isCode === isCode) last.text += part;
    else segments.push({ text: part, isCode });
  };
  for (const piece of pieces(text)) {
    if (piece.kind !== "opaque") add(piece.text, piece.kind === "code");
    // A code span inside a link is still code.
    else
      piece.text
        .split(CODE_SPAN_RE)
        .forEach((part, index) => index % 3 !== 2 && add(part, index % 3 === 1));
  }
  return segments;
}

/** `rewrite` applied to everything that is not code. */
export function mapOutsideCode(text: string, rewrite: (part: string) => string): string {
  return markdownSegments(text)
    .map((segment) => (segment.isCode ? segment.text : rewrite(segment.text)))
    .join("");
}

/** `rewrite` applied to running prose only: no code, math, HTML, link or escape. */
export function mapProse(text: string, rewrite: (prose: string) => string): string {
  return pieces(text)
    .map((piece) => (piece.kind === "prose" ? rewrite(piece.text) : piece.text))
    .join("");
}
