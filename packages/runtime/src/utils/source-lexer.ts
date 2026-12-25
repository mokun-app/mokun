/**
 * Lexical view of a source file: where its comments, string literals and regex
 * literals are. Scans that look for a construct (a call, an assignment, a
 * repeated literal) read the code with those regions masked instead of
 * matching raw text, so a CSP header value or a commented-out call is never
 * mistaken for code and a quote is paired with its own closing quote only.
 */

export type LexKind = "comment" | "string" | "regex";

export interface LexToken {
  kind: LexKind;
  /** Offsets of the whole token (a template chunk: its content). */
  start: number;
  end: number;
  /** Offsets of the content between the delimiters (a comment has none: the whole token). */
  bodyStart: number;
  bodyEnd: number;
  /** A template-literal chunk next to a `${…}` substitution: not a complete value. */
  partial?: boolean;
}

interface Syntax {
  line: readonly string[];
  block: boolean;
  quotes: string;
  triple: readonly string[];
  backtick: "template" | "raw" | null;
  regex: boolean;
  /** Rust: a `'` opens a char literal only when a closing `'` follows, otherwise it is a lifetime. */
  charLiteralOnly: boolean;
}

const JS_SYNTAX: Syntax = {
  line: ["//"],
  block: true,
  quotes: "'\"",
  triple: [],
  backtick: "template",
  regex: true,
  charLiteralOnly: false
};
const C_SYNTAX: Syntax = { ...JS_SYNTAX, triple: ['"""'], backtick: null, regex: false };
const HASH_SYNTAX: Syntax = { ...C_SYNTAX, line: ["#"], block: false, triple: ['"""', "'''"] };

function syntaxFor(rel: string): Syntax {
  const ext = rel.slice(rel.lastIndexOf(".") + 1).toLowerCase();
  if (ext === "py" || ext === "rb") return HASH_SYNTAX;
  if (ext === "php") return { ...C_SYNTAX, line: ["//", "#"] };
  if (ext === "go") return { ...C_SYNTAX, backtick: "raw" };
  if (ext === "rs") return { ...C_SYNTAX, charLiteralOnly: true };
  if (/^(?:java|kt|cs|swift)$/.test(ext)) return C_SYNTAX;
  return JS_SYNTAX;
}

const RUST_CHAR_RE = /^'(?:\\[^']+|[^'\\\n])'/;
const REGEX_PRECEDING_PUNCTUATION = "(,=:[!&|?{;*%~^";
const REGEX_PRECEDING_KEYWORDS = new Set([
  "return",
  "typeof",
  "case",
  "in",
  "of",
  "delete",
  "void",
  "throw",
  "new",
  "else",
  "do",
  "yield",
  "await"
]);

/** Comment, string and regex-literal tokens of `content`, in source order. */
export function lexSource(content: string, rel: string): LexToken[] {
  const tokens: LexToken[] = [];
  lexCode(content, 0, syntaxFor(rel), tokens, false);
  return tokens;
}

/**
 * `content` with the chosen regions blanked to spaces (newlines kept), so
 * offsets and line numbers stay those of the original. String bodies are
 * blanked, their quotes stay.
 */
export function maskSource(
  content: string,
  tokens: readonly LexToken[],
  mask: { comments?: boolean; strings?: boolean }
): string {
  const parts: string[] = [];
  let cursor = 0;
  for (const token of tokens) {
    const masked = token.kind === "comment" ? mask.comments : mask.strings;
    if (!masked) continue;
    const from = token.kind === "comment" ? token.start : token.bodyStart;
    const to = token.kind === "comment" ? token.end : token.bodyEnd;
    parts.push(content.slice(cursor, from), content.slice(from, to).replace(/[^\n]/g, " "));
    cursor = to;
  }
  parts.push(content.slice(cursor));
  return parts.join("");
}

/** Script text with its comments blanked (strings and regexes untouched). */
export function stripComments(content: string, rel = "script.js"): string {
  return maskSource(content, lexSource(content, rel), { comments: true });
}

function pushToken(out: LexToken[], kind: LexKind, start: number, end: number, body?: number[]) {
  out.push({
    kind,
    start,
    end,
    bodyStart: body?.[0] ?? start,
    bodyEnd: body?.[1] ?? end
  });
}

/** Offset after the closing quote of the literal opening at `start`; `closed` is false when the line ends first. */
function scanQuoted(src: string, start: number): { end: number; closed: boolean } {
  const quote = src[start];
  let i = start + 1;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "\\") i += 2;
    else if (ch === quote) return { end: i + 1, closed: true };
    else if (ch === "\n") return { end: i, closed: false };
    else i++;
  }
  return { end: src.length, closed: false };
}

function regexAllowedAt(src: string, at: number): boolean {
  let i = at - 1;
  while (i >= 0 && /\s/.test(src[i]!)) i--;
  if (i < 0) return true;
  const prev = src[i]!;
  // `+` / `-` end an operand when doubled (`i++ / 2`).
  if (prev === "+" || prev === "-") return src[i - 1] !== prev;
  if (REGEX_PRECEDING_PUNCTUATION.includes(prev)) return true;
  let wordStart = i;
  while (wordStart >= 0 && /[A-Za-z]/.test(src[wordStart]!)) wordStart--;
  return REGEX_PRECEDING_KEYWORDS.has(src.slice(wordStart + 1, i + 1));
}

/** Offset after the regex literal opening at `start`, or -1 when the line ends first (a division). */
function scanRegex(src: string, start: number): number {
  let inClass = false;
  for (let i = start + 1; i < src.length && src[i] !== "\n"; i++) {
    const ch = src[i];
    if (ch === "\\") i++;
    else if (ch === "[") inClass = true;
    else if (ch === "]") inClass = false;
    else if (ch === "/" && !inClass) {
      let end = i + 1;
      while (end < src.length && /[a-z]/i.test(src[end]!)) end++;
      return end;
    }
  }
  return -1;
}

function lexTemplate(src: string, start: number, syn: Syntax, out: LexToken[]): number {
  let chunkStart = start + 1;
  let partial = false;
  const chunk = (to: number) => {
    pushToken(out, "string", chunkStart, to);
    if (partial) out[out.length - 1]!.partial = true;
  };
  let i = chunkStart;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "\\") i += 2;
    else if (ch === "`") {
      chunk(i);
      return i + 1;
    } else if (ch === "$" && src[i + 1] === "{") {
      partial = true;
      chunk(i);
      chunkStart = Math.min(src.length, lexCode(src, i + 2, syn, out, true) + 1);
      i = chunkStart;
    } else i++;
  }
  chunk(src.length);
  return src.length;
}

/** Lex code from `from`; inside a template substitution, stop at the `}` that closes it. */
function lexCode(src: string, from: number, syn: Syntax, out: LexToken[], inSubst: boolean) {
  let i = from;
  let depth = 0;
  while (i < src.length) {
    const ch = src[i]!;
    const lineMarker = syn.line.find((marker) => src.startsWith(marker, i));
    if (lineMarker || (syn.regex && i === 0 && src.startsWith("#!"))) {
      const end = src.indexOf("\n", i);
      const stop = end < 0 ? src.length : end;
      pushToken(out, "comment", i, stop);
      i = stop;
    } else if (syn.block && src.startsWith("/*", i)) {
      const close = src.indexOf("*/", i + 2);
      const stop = close < 0 ? src.length : close + 2;
      pushToken(out, "comment", i, stop);
      i = stop;
    } else if (syn.triple.some((marker) => src.startsWith(marker, i))) {
      const marker = src.slice(i, i + 3);
      const close = src.indexOf(marker, i + 3);
      const bodyEnd = close < 0 ? src.length : close;
      pushToken(out, "string", i, close < 0 ? src.length : close + 3, [i + 3, bodyEnd]);
      i = close < 0 ? src.length : close + 3;
    } else if (syn.quotes.includes(ch) && opensLiteral(syn, src, i)) {
      const { end, closed } = scanQuoted(src, i);
      // A quote with no partner on its line is text (an apostrophe in JSX), not a literal.
      if (closed) pushToken(out, "string", i, end, [i + 1, end - 1]);
      i = closed ? end : i + 1;
    } else if (ch === "`" && syn.backtick === "template") {
      i = lexTemplate(src, i, syn, out);
    } else if (ch === "`" && syn.backtick === "raw") {
      const close = src.indexOf("`", i + 1);
      const end = close < 0 ? src.length : close + 1;
      pushToken(out, "string", i, end, [i + 1, close < 0 ? end : close]);
      i = end;
    } else if (ch === "/" && syn.regex && regexAllowedAt(src, i)) {
      const end = scanRegex(src, i);
      if (end < 0) i++;
      else {
        pushToken(out, "regex", i, end, [i + 1, src.lastIndexOf("/", end - 1)]);
        i = end;
      }
    } else if (inSubst && ch === "{") {
      depth++;
      i++;
    } else if (inSubst && ch === "}") {
      if (depth === 0) return i;
      depth--;
      i++;
    } else i++;
  }
  return src.length;
}

function opensLiteral(syn: Syntax, src: string, at: number): boolean {
  return !syn.charLiteralOnly || src[at] !== "'" || RUST_CHAR_RE.test(src.slice(at, at + 12));
}
