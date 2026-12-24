/**
 * Text-file round trip for editors that rebuild a file from lines: decode the
 * bytes the way `workspace_read` shows them, remember the file's byte-level
 * conventions (BOM, encoding, dominant line ending), and write the same
 * conventions back. An editor must never narrow a file it did not mean to
 * change — a CRLF file stays CRLF, a windows-1252 file keeps its umlauts.
 * The agent's text editors read and write a user's file through this module.
 */

import { readFile } from "node:fs/promises";

import { decodeDelimitedBytes, stripBom } from "../run-analysis/run-analysis-delimited-text.js";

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

/**
 * Length of the well-formed UTF-8 multi-byte sequence at `at`; 0 when the bytes
 * there are none (a stray continuation byte, a cut or overlong sequence).
 */
function utf8SequenceLength(bytes: Buffer, at: number): number {
  const lead = bytes[at]!;
  const length =
    lead >= 0xc2 && lead <= 0xdf ? 2 : lead >= 0xe0 && lead <= 0xef ? 3 : lead >= 0xf0 ? 4 : 0;
  if (length === 0 || lead > 0xf4) return 0;
  // The second byte's range excludes overlong forms, surrogates and code points past U+10FFFF.
  const low = lead === 0xe0 ? 0xa0 : lead === 0xf0 ? 0x90 : 0x80;
  const high = lead === 0xed ? 0x9f : lead === 0xf4 ? 0x8f : 0xbf;
  for (let i = 1; i < length; i++) {
    const byte = bytes[at + i];
    if (byte === undefined || byte < (i === 1 ? low : 0x80) || byte > (i === 1 ? high : 0xbf)) {
      return 0;
    }
  }
  return length;
}

/**
 * Where a UTF-8 file is damaged, or `undefined` for a file that is valid or was
 * never UTF-8. A legacy single-byte text almost never forms a UTF-8 multi-byte
 * sequence (it takes an accented capital directly before a symbol), so a file
 * holding at least as many sequences as invalid bytes is UTF-8 with a fault. A
 * byte-order mark declares UTF-8 by itself.
 */
function damagedUtf8Offset(bytes: Buffer, declaredUtf8: boolean): number | undefined {
  let sequences = 0;
  let invalid = 0;
  let first: number | undefined;
  for (let at = 0; at < bytes.length;) {
    if (bytes[at]! < 0x80) {
      at++;
      continue;
    }
    const length = utf8SequenceLength(bytes, at);
    if (length > 0) {
      sequences++;
      at += length;
    } else {
      invalid++;
      first ??= at;
      at++;
    }
  }
  if (declaredUtf8) return first;
  return sequences >= invalid && sequences > 0 ? first : undefined;
}

function damagedUtf8Error(bytes: Buffer, offset: number): string {
  let line = 1;
  for (let at = bytes.indexOf(10); at >= 0 && at < offset; at = bytes.indexOf(10, at + 1)) line++;
  return (
    `The file is UTF-8 with an invalid byte (0x${bytes[offset]!.toString(16).padStart(2, "0")}) ` +
    `at byte offset ${offset} (line ${line}), so this editor cannot write it back without damaging it. ` +
    "Re-encode it with a shell command where one is available, or rewrite the whole file with the " +
    "file-creation tool if losing that byte is acceptable (a read shows the other non-ASCII " +
    "characters garbled, so spell them correctly)."
  );
}

/** {@link damagedUtf8Offset} for bytes decoded as `encoding`. */
function damagedOffsetIn(bytes: Buffer, encoding: string): number | undefined {
  if (encoding === "utf-8" || encoding.startsWith("utf-16")) return undefined;
  return damagedUtf8Offset(bytes, encoding === "utf-8-bom");
}

export function decodeTextFile(
  bytes: Buffer
): { ok: true; text: string; codec: TextFileCodec } | { ok: false; error: string } {
  const decoded = decodeDelimitedBytes(bytes);
  const offset = damagedOffsetIn(bytes, decoded.encoding);
  if (offset !== undefined) return { ok: false, error: damagedUtf8Error(bytes, offset) };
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

/**
 * The file an append adds to, or `undefined` when there is none yet. An append
 * rewrites no existing byte, so a damaged UTF-8 file takes one: its text is
 * then a lossy decode, good for comparison only.
 */
export async function readAppendTarget(
  absPath: string
): Promise<Pick<TextFileSnapshot, "text" | "codec"> | undefined> {
  let bytes: Buffer;
  try {
    bytes = await readFile(absPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  if (damagedOffsetIn(bytes, decodeDelimitedBytes(bytes).encoding) === undefined) {
    return decodeEditable(bytes);
  }
  const text = stripBom(bytes.toString("utf8"));
  return { text, codec: { encoding: "utf-8", eol: detectLineEnding(text) } };
}

/** The bytes to add to the end of a file; a file that does not exist yet starts as UTF-8. */
export function encodeAppendTail(text: string, codec: TextFileCodec | undefined): Buffer {
  const tail = encodeTextFragment(text, codec ?? { encoding: "utf-8", eol: "\n" });
  if (!tail.ok) throw new Error(tail.error);
  return tail.bytes;
}

/** The text of a file as `workspace_read` shows it, for readers that write nothing. */
export async function readDecodedText(absPath: string): Promise<string> {
  return decodedText(await readFile(absPath));
}

/** {@link readDecodedText} for bytes already read. */
export function decodedText(bytes: Buffer): string {
  return decodeDelimitedBytes(bytes).text;
}

/**
 * The bytes of a whole-file rewrite over `previous` (`undefined` for a new
 * file). Changed content keeps the file's encoding and byte-order mark, with
 * the line endings of `text`; `storedDiffers` says when that is not plain
 * UTF-8, and when the old encoding could not be kept. The same text again asks
 * for another representation only, so it is stored as sent; `storedDiffers`
 * names the encoding or mark that drops.
 */
export function encodeOverwrite(
  text: string,
  previous: Buffer | undefined
): { bytes: Buffer; storedDiffers: string[] } {
  const asSent = { bytes: Buffer.from(text, "utf8"), storedDiffers: [] };
  if (!previous?.length) return asSent;
  const read = decodeDelimitedBytes(previous);
  // A NUL outside UTF-16 marks a binary file, which has no encoding to keep.
  if (!read.encoding.startsWith("utf-16") && previous.includes(0)) return asSent;
  const noted = (bytes: Buffer, note: string) => ({ bytes, storedDiffers: [note] });
  if (sameContent(text, read.text)) {
    const dropped = droppedEncodingNote(read.encoding, text);
    return dropped ? noted(asSent.bytes, dropped) : asSent;
  }

  const decoded = decodeTextFile(previous);
  let codec = decoded.ok ? decoded.codec : undefined;
  if (!codec) {
    if (damagedOffsetIn(previous, read.encoding) === undefined) {
      return noted(
        asSent.bytes,
        `The file was read as ${read.encoding}, which this editor cannot write back, so it was written as UTF-8.`
      );
    }
    // A damaged UTF-8 file was UTF-8 all along; only its mark is left to keep.
    if (read.encoding !== "utf-8-bom") return asSent;
    codec = { encoding: "utf-8-bom", eol: "\n" };
  }
  const marked = BYTE_ORDER_MARKS[codec.encoding] !== undefined;
  const encoded = encodeTextFile(marked ? stripBom(text) : text, codec);
  if (!encoded.ok) {
    return noted(
      asSent.bytes,
      `The file was ${codec.encoding} and cannot hold "${encoded.char}", so it was written as UTF-8.`
    );
  }
  if (encoded.bytes.equals(asSent.bytes)) return asSent;
  const stored = codec.encoding === "utf-8-bom" ? "UTF-8 with a byte-order mark" : codec.encoding;
  return noted(
    encoded.bytes,
    `The file was stored as ${stored}, kept from the existing file. Writing the same text again stores it as plain UTF-8.`
  );
}

/** What a file read as `previous` loses when `text` is stored over it as sent. */
function droppedEncodingNote(previous: string, text: string): string | undefined {
  const marked = text.startsWith("\ufeff");
  if (previous === "utf-8") return undefined;
  if (previous === "utf-8-bom") {
    return marked
      ? undefined
      : "The file was UTF-8 with a byte-order mark, now the mark is removed.";
  }
  if (previous.startsWith("utf-16")) {
    const mark = marked ? "with a byte-order mark" : "and the byte-order mark is removed";
    return `The file was ${previous}, now it is UTF-8 ${mark}.`;
  }
  return `The file was read as ${previous}, now it is UTF-8.`;
}

/** Equal apart from how it is stored: byte-order mark and line endings aside. */
function sameContent(a: string, b: string): boolean {
  const plain = (text: string) => withLineEnding(stripBom(text), "\n");
  return plain(a) === plain(b);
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

/** `char` is the first character the encoding cannot hold. */
type EncodedText = { ok: true; bytes: Buffer } | { ok: false; error: string; char: string };

export function encodeTextFile(text: string, codec: TextFileCodec): EncodedText {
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
export function encodeTextFragment(text: string, codec: TextFileCodec): EncodedText {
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
            char,
            error: `The file is windows-1252 and cannot hold "${char}"; nothing was written. Use characters windows-1252 can represent or convert the file to UTF-8.`
          };
        }
        out.push(byte);
      }
      return { ok: true, bytes: Buffer.from(out) };
    }
  }
}
