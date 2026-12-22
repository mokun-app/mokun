import { trimTrailing } from "../utils/char-trim.js";

/**
 * Quoted-scalar helpers for the YAML subset (`yaml-subset.ts`).
 */

const SIMPLE_ESCAPES: Record<string, string> = {
  "0": "\0",
  a: "\x07",
  b: "\b",
  t: "\t",
  "\t": "\t",
  n: "\n",
  v: "\v",
  f: "\f",
  r: "\r",
  e: "\x1b",
  " ": " ",
  '"': '"',
  "/": "/",
  "\\": "\\",
  N: "\u0085",
  _: "\u00a0",
  L: "\u2028",
  P: "\u2029"
};

const HEX_ESCAPE_LENGTH: Record<string, number> = { x: 2, u: 4, U: 8 };

/** Resolve YAML double-quoted escapes (`\"`, `\n`, `é`, …). Unknown escapes stay verbatim. */
export function unescapeDoubleQuoted(text: string): string {
  if (!text.includes("\\")) return text;
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch !== "\\" || i + 1 >= text.length) {
      out += ch;
      continue;
    }
    const next = text[i + 1]!;
    const simple = SIMPLE_ESCAPES[next];
    if (simple !== undefined) {
      out += simple;
      i++;
      continue;
    }
    const hexLength = HEX_ESCAPE_LENGTH[next];
    if (hexLength !== undefined) {
      const hex = text.slice(i + 2, i + 2 + hexLength);
      if (hex.length === hexLength && /^[0-9a-fA-F]+$/.test(hex)) {
        const codePoint = Number.parseInt(hex, 16);
        if (codePoint <= 0x10ffff) {
          out += String.fromCodePoint(codePoint);
          i += 1 + hexLength;
          continue;
        }
      }
    }
    out += ch;
  }
  return out;
}

function endsWithEscapedBreak(line: string): boolean {
  return (line.length - trimTrailing(line, "\\").length) % 2 === 1;
}

/**
 * YAML line folding inside a quoted scalar: a single line break becomes a
 * space, each blank line becomes `\n`, and (double-quoted only) a trailing
 * `\` joins the next line without a space.
 */
export function foldQuotedLines(inner: string, doubleQuoted: boolean): string {
  if (!inner.includes("\n")) return inner;
  const lines = inner.split("\n");
  let out = trimTrailing(lines[0]!, " \t");
  let pendingBlank = 0;
  let joinTight = doubleQuoted && endsWithEscapedBreak(lines[0]!);
  if (joinTight) out = out.slice(0, -1);
  for (let i = 1; i < lines.length; i++) {
    const isLast = i === lines.length - 1;
    let line = lines[i]!.replace(/^[ \t]+/, "");
    if (!isLast) line = trimTrailing(line, " \t");
    if (line === "" && !isLast) {
      pendingBlank++;
      continue;
    }
    if (pendingBlank > 0) out += "\n".repeat(pendingBlank);
    else if (!joinTight) out += " ";
    pendingBlank = 0;
    joinTight = doubleQuoted && !isLast && endsWithEscapedBreak(line);
    out += joinTight ? line.slice(0, -1) : line;
  }
  return out;
}

/** Index of the quote closing the one at `start`, or -1. */
export function findClosingQuote(text: string, start: number): number {
  const quote = text[start];
  for (let i = start + 1; i < text.length; i++) {
    const ch = text[i];
    if (quote === '"' && ch === "\\") {
      i++;
      continue;
    }
    if (ch !== quote) continue;
    if (quote === "'" && text[i + 1] === "'") {
      i++;
      continue;
    }
    return i;
  }
  return -1;
}
