import { closeSync, openSync, readSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import zlib from "node:zlib";

import { openZip } from "../tools/document/zip-read.js";
import {
  MAX_DOCUMENT_ARCHIVE_ENTRY_BYTES,
  MAX_DOCUMENT_ARCHIVE_EXPANDED_BYTES
} from "../tools/document/source-admission.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import {
  decodeKiwiMessage,
  decodeKiwiSchema,
  KiwiFormatError,
  type KiwiValue
} from "./fig-kiwi.js";

/**
 * A Figma `.fig` file read locally (no Figma account, no network). Two
 * containers, told apart by bytes, never by name:
 *
 * - a ZIP (what Figma's "Save local copy" writes today): `canvas.fig` (the
 *   document), `meta.json`, `thumbnail.png`, `images/<sha1 hex>`;
 * - the bare document: an 8-byte magic (`fig-kiwi`, FigJam `fig-jam.`), a
 *   uint32 LE version, then length-prefixed chunks — the Kiwi binary schema,
 *   then the `Message` (`nodeChanges`, `blobs`). Each chunk is raw deflate
 *   or zstd (by its frame magic).
 *
 * Limits are the document plane's archive limits (`source-admission.ts`): a
 * `.fig` is an archive of mostly already-compressed images, so its file size
 * is bounded like an expanded archive.
 */

export interface FigFile {
  /** The decoded root `Message`. */
  message: { [field: string]: KiwiValue };
  version: number;
  /** `meta.json` of a ZIP container (`file_name`, …), when present. */
  meta: Record<string, unknown> | null;
  thumbnail: Uint8Array | null;
  /** Embedded image bytes by lowercase SHA-1 hex (the paint's `image.hash`). */
  images: Map<string, Uint8Array>;
}

export class FigFileError extends Error {}

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04];
const FIG_MAGICS = ["fig-kiwi", "fig-jam."];
const ZSTD_MAGIC = [0x28, 0xb5, 0x2f, 0xfd];
const CANVAS_ENTRY = "canvas.fig";
const IMAGE_ENTRY = /^images\/([0-9a-f]{40})$/i;
const MAX_FIG_FILE_BYTES = MAX_DOCUMENT_ARCHIVE_EXPANDED_BYTES;

const startsWith = (bytes: Uint8Array, magic: readonly number[]): boolean =>
  bytes.length >= magic.length && magic.every((byte, index) => bytes[index] === byte);

const asciiHead = (bytes: Uint8Array): string =>
  String.fromCharCode(...bytes.subarray(0, Math.min(8, bytes.length)));

/** Whether bytes are a bare Figma document (the `canvas.fig` of a ZIP container). */
const isFigDocument = (bytes: Uint8Array): boolean => FIG_MAGICS.includes(asciiHead(bytes));

/**
 * Whether `file` is a `.fig` — a bare document by its magic, or a ZIP whose
 * root holds `canvas.fig` (checked from the central directory names only).
 */
export async function isFigFile(file: string): Promise<boolean> {
  const stat = statSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile()) return false;
  const fd = openSync(file, "r");
  const head = Buffer.alloc(8);
  try {
    readSync(fd, head, 0, head.length, 0);
  } finally {
    closeSync(fd);
  }
  if (isFigDocument(head)) return true;
  if (!startsWith(head, ZIP_MAGIC) || stat.size > MAX_FIG_FILE_BYTES) return false;
  const zip = await openZip(file, () => false);
  return zip.names.includes(CANVAS_ENTRY);
}

function decompress(chunk: Uint8Array): Uint8Array {
  const options = { maxOutputLength: MAX_DOCUMENT_ARCHIVE_EXPANDED_BYTES };
  try {
    if (startsWith(chunk, ZSTD_MAGIC)) {
      // node:zlib zstd: Node ≥ 22.15 / 23.8 (the bundled runtime is newer).
      if (typeof zlib.zstdDecompressSync !== "function") {
        throw new FigFileError("This Node.js has no zstd decoder; update Mokun.");
      }
      return zlib.zstdDecompressSync(chunk, options);
    }
    return zlib.inflateRawSync(chunk, options);
  } catch (error) {
    if (error instanceof FigFileError) throw error;
    throw new FigFileError("The Figma document is damaged (a chunk does not decompress).");
  }
}

/** The chunks after the 12-byte header: `uint32 LE length` + bytes, to the end. */
function chunksOf(bytes: Uint8Array): Uint8Array[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: Uint8Array[] = [];
  let offset = 12;
  while (offset + 4 <= bytes.length) {
    const length = view.getUint32(offset, true);
    offset += 4;
    if (offset + length > bytes.length) break;
    chunks.push(bytes.subarray(offset, offset + length));
    offset += length;
  }
  return chunks;
}

/** Decode a bare Figma document (`fig-kiwi` …). */
export function decodeFigDocument(bytes: Uint8Array): {
  message: { [field: string]: KiwiValue };
  version: number;
} {
  if (!isFigDocument(bytes) || bytes.length < 12) {
    throw new FigFileError("Not a Figma document.");
  }
  const version = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(8, true);
  const [schemaChunk, dataChunk] = chunksOf(bytes);
  if (!schemaChunk || !dataChunk) throw new FigFileError("The Figma document is truncated.");
  try {
    const schema = decodeKiwiSchema(decompress(schemaChunk));
    return { message: decodeKiwiMessage(schema, decompress(dataChunk)), version };
  } catch (error) {
    if (error instanceof KiwiFormatError) {
      throw new FigFileError(`The Figma document could not be read: ${error.message}`);
    }
    throw error;
  }
}

/** Read a `.fig` file (either container). */
export async function readFigFile(file: string): Promise<FigFile> {
  const stat = statSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile()) throw new FigFileError("The selected file no longer exists.");
  if (stat.size > MAX_FIG_FILE_BYTES) {
    throw new FigFileError("The Figma file is larger than the size limit.");
  }
  const bytes = new Uint8Array(await readFile(file));
  if (isFigDocument(bytes)) {
    return { ...decodeFigDocument(bytes), meta: null, thumbnail: null, images: new Map() };
  }
  if (!startsWith(bytes, ZIP_MAGIC)) throw new FigFileError("Not a Figma file.");
  const zip = await openZip(
    bytes,
    (name) =>
      name === CANVAS_ENTRY ||
      name === "meta.json" ||
      name === "thumbnail.png" ||
      IMAGE_ENTRY.test(name)
  );
  const canvas = zip.bytes(CANVAS_ENTRY);
  if (!canvas) throw new FigFileError("Not a Figma file (no canvas.fig inside).");
  if (canvas.length > MAX_DOCUMENT_ARCHIVE_ENTRY_BYTES) {
    throw new FigFileError("The Figma document is larger than the size limit.");
  }
  let meta: Record<string, unknown> | null = null;
  const metaText = zip.text("meta.json");
  if (metaText) {
    try {
      const parsed: unknown = JSON.parse(metaText);
      meta = isRecord(parsed) ? parsed : null;
    } catch (error) {
      // meta.json is optional chrome (the file name); a broken one is just absent.
      noteSuppressedError("fig-file.meta", error, "probe");
    }
  }
  const images = new Map<string, Uint8Array>();
  for (const name of zip.names) {
    const hash = IMAGE_ENTRY.exec(name)?.[1];
    const data = hash ? zip.bytes(name) : null;
    if (hash && data) images.set(hash.toLowerCase(), data);
  }
  return {
    ...decodeFigDocument(canvas),
    meta,
    thumbnail: zip.bytes("thumbnail.png"),
    images
  };
}
