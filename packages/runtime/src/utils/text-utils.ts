/**
 * Text manipulation and terminal sanitization utilities.
 */

import { graphemeCutIndex } from "./text-segmentation.js";

const TRUNCATION_SUFFIX = "… [truncated]";

// TextEncoder, not Buffer: this module is also bundled into browser code.
const utf8 = new TextEncoder();

function utf8ByteLength(text: string): number {
  return utf8.encode(text).length;
}

/** Cuts at a grapheme boundary so at most `maxLen` code units of `text` stay, followed by `suffix`. */
export function truncate(text: string, maxLen: number, suffix = TRUNCATION_SUFFIX): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, graphemeCutIndex(text, maxLen))}${suffix}`;
}

/** `text` cut so it is at most `maxLen` code units including the ellipsis that marks the cut. */
export function truncateWithin(text: string, maxLen: number): string {
  return text.length > maxLen ? truncate(text, maxLen - 1, "…") : text;
}

/**
 * {@link truncate} that keeps the END: for a chronological machine log, whose verdict is last.
 * Budgets by code units — not for human text.
 */
export function truncateStart(text: string, maxLen: number, prefix = "…"): string {
  if (text.length <= maxLen) return text;
  return `${prefix}${text.slice(graphemeCutIndex(text, text.length - maxLen))}`;
}

/**
 * Cuts at a grapheme boundary so the kept prefix is at most `maxBytes` of UTF-8,
 * followed by `suffix` (not counted). A wire budget counts bytes, not characters:
 * a CJK glyph is three bytes, an emoji four.
 */
export function truncateUtf8Bytes(text: string, maxBytes: number, suffix = ""): string {
  // Three bytes per UTF-16 unit is the ceiling (a surrogate pair is four per two).
  if (text.length * 3 <= maxBytes) return text;
  if (utf8ByteLength(text) <= maxBytes) return text;
  // Bytes grow with the cut, so the largest cut that fits is a binary search.
  let fits = 0;
  let over = Math.min(text.length, maxBytes) + 1;
  while (over - fits > 1) {
    const mid = (fits + over) >> 1;
    if (utf8ByteLength(text.slice(0, graphemeCutIndex(text, mid))) <= maxBytes) fits = mid;
    else over = mid;
  }
  const cut = graphemeCutIndex(text, fits);
  return `${text.slice(0, cut)}${suffix}`;
}

/** `truncate` over trimmed text with a bare ellipsis — the shape of check and command output summaries. */
export function truncateTrimmed(text: string, maxLen: number): string {
  return truncate(text.trim(), maxLen, "…");
}

/**
 * `text` without its trailing run of characters from `chars` (one UTF-16 unit
 * each). For text from outside: `/[.,;]+$/` rescans a run that does not end the
 * text from each of its characters, so a page with 50,000 commas blocks the
 * event loop for a second. White space has `trimEnd()`.
 */
export function trimTrailing(text: string, chars: string): string {
  let end = text.length;
  while (end > 0 && chars.includes(text[end - 1]!)) end--;
  return text.slice(0, end);
}

/**
 * `text` without its spans from a match of `open` to the next match of `close`
 * (both global); a span that never closes stays. `/open[\s\S]*?close/g` scans to
 * the end once per unclosed opening; here the first missing `close` ends the search.
 * `replacement` stands in for each removed span (default: nothing).
 */
export function removeSpans(
  text: string,
  open: RegExp,
  close: RegExp,
  replacement: (span: string) => string = () => ""
): string {
  let out = "";
  let from = 0;
  for (;;) {
    open.lastIndex = from;
    const start = open.exec(text);
    if (!start) break;
    close.lastIndex = open.lastIndex;
    if (!close.test(text)) break;
    out += text.slice(from, start.index) + replacement(text.slice(start.index, close.lastIndex));
    from = close.lastIndex;
  }
  return out + text.slice(from);
}

function stripBackspaceSequences(text: string): string {
  let value = text;
  while (true) {
    const next = value.replace(/[^\n]\x08/g, "");
    if (next === value) return next;
    value = next;
  }
}

export function sanitizeTerminalOutput(text: string): string {
  let value = text;
  // OSC sequences
  value = value.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "");
  // CSI sequences
  value = value.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "");
  // Single-character ESC sequences
  value = value.replace(/\x1b[@-_]/g, "");
  // Normalize CRLF and CR
  value = value.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  // Handle backspaces
  value = stripBackspaceSequences(value);
  // Remove non-printable
  value = value.replace(/[\x00-\x08\x0B-\x1F\x7F]/g, "");
  return value;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

/** Zero code points of the decimal-digit scripts numbers arrive in (ASCII, Arabic-Indic, Persian, Devanagari, Thai, fullwidth …). */
const DIGIT_ZEROS = [
  0x30, 0x660, 0x6f0, 0x7c0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66, 0xe50,
  0xed0, 0xf20, 0x1040, 0x17e0, 0x1810, 0xff10
];

/**
 * Any decimal-digit script → ASCII digits; Arabic decimal/group marks → "." / ",".
 */
export function asciiDigits(text: string): string {
  return text
    .replace(/\p{Nd}/gu, (digit) => {
      const code = digit.codePointAt(0)!;
      for (const zero of DIGIT_ZEROS) {
        if (code >= zero && code <= zero + 9) return String(code - zero);
      }
      return digit;
    })
    .replace(/\u066b/g, ".")
    .replace(/\u066c/g, ",");
}

/** Currency marks around a figure: any `\p{Sc}` sign, a currency written as a letter (円 元 원 kr zł …), an ISO code. */
const CURRENCY_AFFIX = String.raw`(?:R\$|[A-Z]{3}|[\p{Sc}円圓元원]|kr|zł|Kč|Ft|лв|руб\.?)`;
const LEADING_CURRENCY_RE = new RegExp(String.raw`^${CURRENCY_AFFIX}\s?`, "u");
const TRAILING_CURRENCY_RE = new RegExp(String.raw`\s?${CURRENCY_AFFIX}$`, "u");
/** Group marks that only ever separate digit groups: spaces (plain, no-break, narrow, thin) and the Swiss apostrophe. */
const SPACE_GROUP_RE = /(?<=\d)[ \u00A0\u202F\u2009'\u2019](?=\d{3}(?!\d))/g;
/** Indian lakh grouping: 1,23,45,678 (pairs, then a final group of three). */
const LAKH_RE = /^\d{1,2}(?:,\d{2})+,\d{3}(?=[.]\d+$|$)/;

export interface NumericCore {
  /** Sign + digits with at most "." and "," left for the caller's decimal rule. */
  text: string;
  percent: boolean;
}

/**
 * The figure inside a numeric cell, in every script and convention: digits of
 * any script, currency before or after (€ ₹ ₩ 円 元 kr zł R$ CHF …), `%`,
 * negatives written −, △ or ▲ (Japanese accounts), groups split by spaces,
 * no-break spaces or apostrophes, Indian lakh grouping. What remains is a sign,
 * digits and "." / "," — each parser keeps its own decimal-mark rule.
 * Null when the cell is not one figure.
 */
export function numericCore(raw: string): NumericCore | null {
  let text = asciiDigits(raw).replace(/，/g, ",").replace(/．/g, ".").trim();
  let percent = false;
  if (/[%％]$/.test(text)) {
    percent = true;
    text = text.slice(0, -1).trim();
  }
  let sign = "";
  const signMatch = /^([-+−–△▲])\s?/.exec(text);
  if (signMatch) {
    sign = signMatch[1] === "+" ? "" : "-";
    text = text.slice(signMatch[0].length);
  }
  text = text.replace(LEADING_CURRENCY_RE, "").replace(TRAILING_CURRENCY_RE, "").trim();
  if (!sign) {
    const inner = /^([-+−–△▲])\s?/.exec(text);
    if (inner) {
      sign = inner[1] === "+" ? "" : "-";
      text = text.slice(inner[0].length);
    }
  }
  text = text.replace(SPACE_GROUP_RE, "");
  if (LAKH_RE.test(text)) text = text.replace(/,/g, "");
  if (!/^\d[\d.,]*(?:[eE][+-]?\d+)?$/.test(text) || /[.,]$/.test(text)) return null;
  return { text: `${sign}${text}`, percent };
}

/**
 * `decodeURIComponent` for a reference taken from a page: a stray `%` that is
 * not an escape (`100%.png`) names the file as written, it is not an error.
 */
export function decodeUriComponentOrRaw(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  euro: "€",
  pound: "£",
  copy: "©",
  reg: "®",
  hellip: "…",
  ndash: "–",
  mdash: "—"
};

/** Display text of a snippet that still carries HTML entities (`&quot;`, `&#39;`, `&#x20AC;`); unknown ones stay. */
export function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (whole, body: string) => {
    if (body.startsWith("#")) {
      const code = /^#x/i.test(body) ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : whole;
    }
    return NAMED_HTML_ENTITIES[body.toLowerCase()] ?? whole;
  });
}
