/**
 * Text-file round trip for editors that rebuild a file from lines: decode the
 * bytes the way `workspace_read` shows them, remember the file's byte-level
 * conventions (BOM, encoding, dominant line ending), and write the same
 * conventions back. An editor must never narrow a file it did not mean to
 * change — a CRLF file stays CRLF, a windows-1252 file keeps its umlauts.
 * The agent's text editors read and write a user's file through this module.
 */

import { readFile } from "node:fs/promises";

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
  const refused = {
    ok: false as const,
    error: `The file is encoded as ${decoded.encoding}, which this editor cannot write back without damaging it. Edit it with a tool that preserves the encoding, or convert it to UTF-8 first.`
  };
  if (!SUPPORTED_ENCODINGS.has(decoded.encoding)) return refused;
  const codec: TextFileCodec = {
    encoding: decoded.encoding as TextEncodingKind,
    eol: detectLineEnding(decoded.text)
  };
  // Strict UTF-8 is lossless by construction; a BOM or legacy decode may not be.
  if (codec.encoding !== "utf-8") {
    const back = encodeTextFile(decoded.text, codec);
    if (!back.ok || !back.bytes.equals(bytes)) return refused;
  }
  return { ok: true, text: decoded.text, codec };
}

export interface TextFileSnapshot {
  text: string;
  codec: TextFileCodec;
  /** The file as it is on disk: the pre-image of a conflict check or rollback. */
  bytes: Buffer;
}

/** Decode `bytes` for an editor; throws when they cannot be written back intact. */
export function decodeEditable(bytes: Buffer): TextFileSnapshot {
  const decoded = decodeTextFile(bytes);
  if (!decoded.ok) throw new Error(decoded.error);
  return { text: decoded.text, codec: decoded.codec, bytes };
}

export async function readTextFile(absPath: string): Promise<TextFileSnapshot> {
  return decodeEditable(await readFile(absPath));
}

/** {@link readTextFile}, or `undefined` when there is no file yet. */
export async function readTextFileIfPresent(
  absPath: string
): Promise<TextFileSnapshot | undefined> {
  let bytes: Buffer;
  try {
    bytes = await readFile(absPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  return decodeEditable(bytes);
}

/** The bytes to add to the end of a file; a file that does not exist yet starts as UTF-8. */
export function encodeAppendTail(text: string, codec: TextFileCodec | undefined): Buffer {
  const tail = encodeTextFragment(text, codec ?? { encoding: "utf-8", eol: "\n" });
  if (!tail.ok) throw new Error(tail.error);
  return tail.bytes;
}

/** The text of a file as `workspace_read` shows it, for readers that write nothing. */
export async function readDecodedText(absPath: string): Promise<string> {
  return decodeDelimitedBytes(await readFile(absPath)).text;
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

const BYTE_ORDER_MARKS: Partial<Record<TextEncodingKind, Buffer>> = {
  "utf-8-bom": Buffer.from([0xef, 0xbb, 0xbf]),
  "utf-16le": Buffer.from([0xff, 0xfe]),
  "utf-16be": Buffer.from([0xfe, 0xff])
};

export function encodeTextFile(
  text: string,
  codec: TextFileCodec
): { ok: true; bytes: Buffer } | { ok: false; error: string } {
  const body = encodeTextFragment(text, codec);
  const mark = BYTE_ORDER_MARKS[codec.encoding];
  if (!body.ok || !mark) return body;
  return { ok: true, bytes: Buffer.concat([mark, body.bytes]) };
}

/** {@link encodeTextFile} for editors that fail by throwing. */
export function encodeEditable(text: string, codec: TextFileCodec): Buffer {
  const encoded = encodeTextFile(text, codec);
  if (!encoded.ok) throw new Error(encoded.error);
  return encoded.bytes;
}

/** `text` as the bytes of a part of the file: no byte-order mark, so it can be appended. */
export function encodeTextFragment(
  text: string,
  codec: TextFileCodec
): { ok: true; bytes: Buffer } | { ok: false; error: string } {
  switch (codec.encoding) {
    case "utf-8":
    case "utf-8-bom":
      return { ok: true, bytes: Buffer.from(text, "utf8") };
    case "utf-16le":
      return { ok: true, bytes: Buffer.from(text, "utf16le") };
    case "utf-16be": {
      const body = Buffer.from(text, "utf16le");
      body.swap16();
      return { ok: true, bytes: body };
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
