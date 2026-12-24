/**
 * Text prep for delimited loads — encodings, BOM, Excel SEP=, leading comments.
 *
 * Extends the run_analysis delimited plane so "CSV" means the practical dialect
 * soup (UTF-8/BOM, UTF-16, windows-1252 bank exports, Excel `SEP=;`) without
 * minting a second parser stack.
 */

import { createRequire } from "node:module";
import type { analyse as Analyse } from "chardet";

import { loadOnce } from "../utils/load-once.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

const requireOwn = createRequire(import.meta.url);
const chardet = loadOnce(() => requireOwn("chardet") as { analyse: typeof Analyse });

const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const UTF16LE_BOM = Buffer.from([0xff, 0xfe]);
const UTF16BE_BOM = Buffer.from([0xfe, 0xff]);

function hasPrefix(buf: Buffer, prefix: Buffer): boolean {
  if (buf.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    if (buf[i] !== prefix[i]) return false;
  }
  return true;
}

/**
 * Decode file bytes for delimited analysis. Prefer UTF-8 (with BOM), then
 * UTF-16 BOMs, then the detected legacy charset (windows-1252 for Latin text
 * such as European bank/Excel locale exports).
 */
export function decodeDelimitedBytes(buf: Buffer): { text: string; encoding: string } {
  if (buf.length === 0) return { text: "", encoding: "utf-8" };

  if (hasPrefix(buf, UTF8_BOM)) {
    return { text: buf.subarray(3).toString("utf8"), encoding: "utf-8-bom" };
  }
  if (hasPrefix(buf, UTF16LE_BOM)) {
    return {
      // Buffer handles UTF-16LE directly; the Decoder union here omits the label.
      text: buf.subarray(2).toString("utf16le"),
      encoding: "utf-16le"
    };
  }
  if (hasPrefix(buf, UTF16BE_BOM)) {
    // Decode UTF-16BE by byte-swapping into LE (Buffer's toString set has no BE).
    const swapped = Buffer.from(buf.subarray(2));
    swapped.swap16();
    return {
      text: swapped.toString("utf16le"),
      encoding: "utf-16be"
    };
  }

  try {
    return {
      text: new TextDecoder("utf-8", { fatal: true }).decode(buf),
      encoding: "utf-8"
    };
  } catch (error) {
    noteSuppressedError("run-analysis-delimited-text.decodeDelimitedBytes", error, "probe");
    return decodeLegacyBytes(buf);
  }
}

/** Any WHATWG label is accepted at runtime; unknown ones throw (caught). */
type DecoderLabel = ConstructorParameters<typeof TextDecoder>[0];

/** chardet's statistics settle long before a large export ends. */
const DETECT_SAMPLE_BYTES = 64 * 1024; // @provenance design

/**
 * Latin single-byte guesses all decode as windows-1252, as before: chardet
 * cannot tell them apart reliably, and windows-1252 is what European bank and
 * Excel exports use (it also keeps € at 0x80).
 */
const LATIN_SINGLE_BYTE = new Set([
  "iso-8859-1",
  "iso-8859-2",
  "iso-8859-9",
  "windows-1250",
  "windows-1252",
  "windows-1254"
]);

const MULTI_BYTE = new Set(["big5", "euc-jp", "euc-kr", "gb18030", "shift_jis"]);

/** Bytes windows-1252 leaves undefined: a file holding one is no Western text. */
const UNDEFINED_IN_WINDOWS_1252 = new Set([0x81, 0x8d, 0x8f, 0x90, 0x9d]);

/**
 * East Asian prose and lists put characters side by side or end them on a high
 * byte; an accented Western letter read as a lead byte swallows the ASCII
 * letter after it and stands alone. Share of characters that show the former,
 * on invented samples: 1.0 for Big5, Shift_JIS, GBK, EUC-KR and EUC-JP
 * sentences and lists; 0 – 0.46 for German text that decodes as Big5 or
 * GB18030 (0.46 only for compounds chaining ü, ß and ö).
 * @provenance measured
 */
const MIN_CARRIED_SHARE = 2 / 3;

/** Bytes of the character starting at `at`, in a sequence the decoder accepts. */
function characterLength(buf: Buffer, at: number, label: string): number {
  const lead = buf[at]!;
  if (lead < 0x80) return 1;
  // Half-width katakana is one byte.
  if (label === "shift_jis" && lead >= 0xa1 && lead <= 0xdf) return 1;
  if (label === "euc-jp" && lead === 0x8f) return 3;
  const second = buf[at + 1] ?? 0;
  return label === "gb18030" && second >= 0x30 && second <= 0x39 ? 4 : 2;
}

/** Whether the bytes carry a multi-byte reading, not just permit it. */
function carriesMultiByte(buf: Buffer, label: string): boolean {
  let characters = 0;
  let carried = 0;
  let neighbour = false;
  for (let at = 0; at < buf.length;) {
    const length = characterLength(buf, at, label);
    const wide = buf[at]! >= 0x80;
    if (wide) {
      characters++;
      const highTail = length > 1 && buf[at + length - 1]! >= 0x80;
      if (highTail || neighbour || (buf[at + length] ?? 0) >= 0x80) carried++;
    }
    neighbour = wide;
    at += length;
  }
  return carried >= characters * MIN_CARRIED_SHARE;
}

/**
 * Non-UTF-8 bytes in any script: Japanese Excel saves CSV as Shift_JIS,
 * Chinese as GB18030 / Big5, Korean as EUC-KR, Russian as windows-1251 —
 * all of which become mojibake when read as
 * windows-1252. A candidate is used only if it decodes the whole file
 * without an invalid sequence, and a multi-byte one over a possible
 * windows-1252 reading only if the bytes carry it.
 */
function decodeLegacyBytes(buf: Buffer): { text: string; encoding: string } {
  const sample = buf.subarray(0, DETECT_SAMPLE_BYTES);
  for (const match of chardet().analyse(sample)) {
    if (match.confidence <= 0) break;
    const label = match.name.toLowerCase();
    if (LATIN_SINGLE_BYTE.has(label)) break;
    if (label === "utf-8" || label === "ascii") continue;
    try {
      const text = new TextDecoder(label as DecoderLabel, { fatal: true }).decode(buf);
      const western =
        MULTI_BYTE.has(label) &&
        !carriesMultiByte(sample, label) &&
        !sample.some((byte) => UNDEFINED_IN_WINDOWS_1252.has(byte));
      if (western) break;
      return { text, encoding: label };
    } catch (error) {
      noteSuppressedError("run-analysis-delimited-text.decodeLegacyBytes", error, "probe");
    }
  }
  return {
    text: new TextDecoder("windows-1252").decode(buf),
    encoding: "windows-1252"
  };
}

/** Strip a leading Unicode BOM if present on already-decoded text. */
export function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/**
 * Excel "SEP=;" / "sep=," first-line dialect — forces the delimiter and drops
 * the control line so it is not treated as a header.
 */
export function takeExcelSepDirective(text: string): {
  text: string;
  forcedDelimiter?: string;
} {
  const match = /^(SEP=(.))(?:\r\n|\n|\r)/i.exec(text);
  if (!match) return { text };
  const delim = match[2];
  if (!delim || delim.length !== 1) return { text };
  return { text: text.slice(match[0].length), forcedDelimiter: delim };
}

/**
 * Drop leading `#` / `//` comment lines and blank lines before the first data
 * row. Mid-file comments stay (they may be data).
 */
export function stripLeadingCommentLines(text: string): string {
  const lines = text.split(/\r?\n|\n|\r/);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!.trim();
    if (line === "" || line.startsWith("#") || line.startsWith("//")) {
      i++;
      continue;
    }
    break;
  }
  if (i === 0) return text;
  return lines.slice(i).join("\n");
}

export interface NormalizedDelimitedText {
  text: string;
  forcedDelimiter?: string;
}

/** Full prep pipeline before delimiter sniff / parse. */
export function normalizeDelimitedText(text: string): NormalizedDelimitedText {
  let next = stripBom(text);
  const sep = takeExcelSepDirective(next);
  next = sep.text;
  next = stripLeadingCommentLines(next);
  return sep.forcedDelimiter
    ? { text: next, forcedDelimiter: sep.forcedDelimiter }
    : { text: next };
}
