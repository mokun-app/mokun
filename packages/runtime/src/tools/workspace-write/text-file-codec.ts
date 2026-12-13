/**
 * Text-file round trip for editors that rebuild a file from lines: decode the
 * bytes the way `workspace_read` shows them, remember the file's byte-level
 * conventions (BOM, encoding, dominant line ending), and write the same
 * conventions back. An editor must never narrow a file it did not mean to
 * change — a CRLF file stays CRLF, a windows-1252 file keeps its umlauts.
 */

import { decodeDelimitedBytes } from "../run-analysis-delimited-text.js";

export type LineEnding = "\n" | "\r\n";

export type TextEncodingKind = "utf-8" | "utf-8-bom" | "utf-16le" | "utf-16be" | "windows-1252";

export interface TextFileCodec {
  encoding: TextEncodingKind;
  eol: LineEnding;
}

const SUPPORTED_ENCODINGS = new Set<string>([
  "utf-8",
  "utf-8-bom",
  "utf-16le",
  "utf-16be",
  "windows-1252"
]);

/** Dominant line ending of `text`; a tie (or no break at all) is LF. */
export function detectLineEnding(text: string): LineEnding {
  let crlf = 0;
  let lf = 0;
  for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) {
    if (i > 0 && text.charCodeAt(i - 1) === 13) crlf++;
    else lf++;
  }
  return crlf > lf ? "\r\n" : "\n";
}

/** Rewrite every line break in `text` (LF or CRLF) to `eol`. */
export function withLineEnding(text: string, eol: LineEnding): string {
  return text.replace(/\r?\n/g, eol);
}

export function decodeTextFile(
  bytes: Buffer
): { ok: true; text: string; codec: TextFileCodec } | { ok: false; error: string } {
  const decoded = decodeDelimitedBytes(bytes);
  if (!SUPPORTED_ENCODINGS.has(decoded.encoding)) {
    return {
      ok: false,
      error: `The file is encoded as ${decoded.encoding}, which this editor cannot write back without damaging it. Edit it with a tool that preserves the encoding, or convert it to UTF-8 first.`
    };
  }
  return {
    ok: true,
    text: decoded.text,
    codec: {
      encoding: decoded.encoding as TextEncodingKind,
      eol: detectLineEnding(decoded.text)
    }
  };
}

let windows1252Reverse: Map<string, number> | undefined;

function windows1252Byte(char: string): number | undefined {
  if (!windows1252Reverse) {
    const decoder = new TextDecoder("windows-1252");
    windows1252Reverse = new Map();
    for (let b = 0; b < 256; b++) {
      windows1252Reverse.set(decoder.decode(Uint8Array.of(b)), b);
    }
  }
  return windows1252Reverse.get(char);
}

export function encodeTextFile(
  text: string,
  codec: TextFileCodec
): { ok: true; bytes: Buffer } | { ok: false; error: string } {
  switch (codec.encoding) {
    case "utf-8":
      return { ok: true, bytes: Buffer.from(text, "utf8") };
    case "utf-8-bom":
      return {
        ok: true,
        bytes: Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, "utf8")])
      };
    case "utf-16le":
      return {
        ok: true,
        bytes: Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")])
      };
    case "utf-16be": {
      const body = Buffer.from(text, "utf16le");
      body.swap16();
      return { ok: true, bytes: Buffer.concat([Buffer.from([0xfe, 0xff]), body]) };
    }
    case "windows-1252": {
      const out: number[] = [];
      for (const char of text) {
        const byte = windows1252Byte(char);
        if (byte === undefined) {
          return {
            ok: false,
            error: `The file is windows-1252 and cannot hold "${char}"; nothing was written. Use characters windows-1252 can represent or convert the file to UTF-8.`
          };
        }
        out.push(byte);
      }
      return { ok: true, bytes: Buffer.from(out) };
    }
  }
}
