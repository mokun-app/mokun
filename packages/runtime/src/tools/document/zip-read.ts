/**
 * In-process ZIP reading for container formats (docx/pptx/xlsx parts, epub,
 * email attachments later). Replaces per-part `unzip -p` shell spawns in the
 * format readers. Resource limits mirror source admission so a zip bomb that
 * passed the inventory check still cannot expand past them here.
 */

import { readFile } from "node:fs/promises";

import { strFromU8, unzipSync } from "fflate";

import {
  MAX_DOCUMENT_ARCHIVE_ENTRIES,
  MAX_DOCUMENT_ARCHIVE_ENTRY_BYTES,
  MAX_DOCUMENT_ARCHIVE_EXPANDED_BYTES
} from "./archive-limits.js";

export class ZipLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ZipLimitError";
  }
}

export interface ZipParts {
  names: string[];
  /** Decoded UTF-8 text of an entry (null when absent or filtered out). */
  text(name: string): string | null;
  bytes(name: string): Uint8Array | null;
}

const EOCD_SIGNATURE = 0x06054b50; // @provenance external ZIP APPNOTE: end of central directory signature
const CENTRAL_SIGNATURE = 0x02014b50; // @provenance external ZIP APPNOTE: central directory file header signature
const LOCAL_HEADER_BYTES = 30; // @provenance external ZIP APPNOTE: fixed size of a local file header
const ZIP64_SENTINEL = 0xffffffff; // @provenance external ZIP APPNOTE: field value that defers to the ZIP64 record

/** One central-directory row; `dataStart` is where the entry's (compressed) bytes begin. */
export interface ZipDirectoryEntry {
  name: string;
  /** Uncompressed size the directory claims. */
  size: number;
  compressedSize: number;
  method: number;
  encrypted: boolean;
  symlink: boolean;
  dataStart: number;
}

const EOCD_MIN_BYTES = 22; // @provenance external ZIP APPNOTE: fixed size of the end-of-central-directory record
const EOCD_SEARCH_BYTES = 0xffff + EOCD_MIN_BYTES; // @provenance external ZIP APPNOTE: 16-bit comment length bounds the record's distance from the end
const UNIX_HOST = 3; // @provenance external ZIP APPNOTE: "version made by" host byte for Unix attributes
const UNIX_TYPE_MASK = 0xf000; // @provenance external POSIX st_mode file-type bits
const UNIX_SYMLINK = 0xa000; // @provenance external POSIX st_mode S_IFLNK
const LOCAL_SIGNATURE = 0x04034b50; // @provenance external ZIP APPNOTE: local file header signature

/**
 * Walk the central directory (the one `unzipSync` reads) and reject shapes
 * that make extraction cost more than the bytes on disk: stored entries whose
 * sizes disagree (the reader copies by the compressed size), and entries that
 * share or overlap local data, which lets many directory rows point at one
 * payload. Total compressed bytes then cannot exceed the file. Nothing is
 * inflated; the entry-count cap is the caller's to apply to the returned rows.
 */
export function readZipDirectory(data: Uint8Array): ZipDirectoryEntry[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let eocd = data.length - EOCD_MIN_BYTES;
  const searchEnd = Math.max(0, data.length - EOCD_SEARCH_BYTES);
  while (eocd >= searchEnd && view.getUint32(eocd, true) !== EOCD_SIGNATURE) eocd -= 1;
  if (eocd < searchEnd) throw new ZipLimitError("Archive directory is malformed.");
  const count = view.getUint16(eocd + 8, true);
  let at = view.getUint32(eocd + 16, true);
  const entries: ZipDirectoryEntry[] = [];
  const spans: Array<{ start: number; end: number }> = [];
  for (let i = 0; i < count; i += 1) {
    if (at + 46 > data.length || view.getUint32(at, true) !== CENTRAL_SIGNATURE) {
      throw new ZipLimitError("Archive directory is malformed.");
    }
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const compressed = view.getUint32(at + 20, true);
    const original = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const offset = view.getUint32(at + 42, true);
    if (compressed === ZIP64_SENTINEL || original === ZIP64_SENTINEL || offset === ZIP64_SENTINEL) {
      throw new ZipLimitError("Archive uses sizes beyond the supported limit.");
    }
    if (method === 0 && compressed !== original) {
      throw new ZipLimitError("Archive has a stored entry whose sizes disagree.");
    }
    if (
      offset + LOCAL_HEADER_BYTES > data.length ||
      at + 46 + nameLength > data.length ||
      view.getUint32(offset, true) !== LOCAL_SIGNATURE
    ) {
      throw new ZipLimitError("Archive directory points past the end of the file.");
    }
    const dataStart =
      offset +
      LOCAL_HEADER_BYTES +
      view.getUint16(offset + 26, true) +
      view.getUint16(offset + 28, true);
    if (dataStart + compressed > data.length) {
      throw new ZipLimitError("Archive directory points past the end of the file.");
    }
    spans.push({ start: offset, end: dataStart + compressed });
    const utf8 = (flags & 0x800) !== 0;
    const unixMode = view.getUint32(at + 38, true) >>> 16;
    entries.push({
      name: strFromU8(data.subarray(at + 46, at + 46 + nameLength), !utf8),
      size: original,
      compressedSize: compressed,
      method,
      encrypted: (flags & 1) !== 0,
      symlink: data[at + 5] === UNIX_HOST && (unixMode & UNIX_TYPE_MASK) === UNIX_SYMLINK,
      dataStart
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  spans.sort((a, b) => a.start - b.start);
  for (let i = 1; i < spans.length; i += 1) {
    if (spans[i]!.start < spans[i - 1]!.end) {
      throw new ZipLimitError("Archive entries overlap.");
    }
  }
  return entries;
}

/**
 * Open a zip and extract the entries `want` accepts (all names are always
 * listed). Entry and total expanded sizes are bounded.
 */
export async function openZip(
  source: string | Uint8Array,
  want: (name: string) => boolean
): Promise<ZipParts> {
  return openZipBytes(
    typeof source === "string" ? new Uint8Array(await readFile(source)) : source,
    want
  );
}

/**
 * `openZip` for bytes already in memory: the same bounds, without waiting.
 * Every limit is judged on the directory before fflate runs, and fflate
 * inflates only the entries that passed, so the bound never depends on which
 * malformed shapes the inflater itself happens to reject first.
 */
export function openZipBytes(data: Uint8Array, want: (name: string) => boolean): ZipParts {
  const directory = readZipDirectory(data);
  if (directory.length > MAX_DOCUMENT_ARCHIVE_ENTRIES) {
    throw new ZipLimitError(`Archive has more than ${MAX_DOCUMENT_ARCHIVE_ENTRIES} entries.`);
  }
  const admitted = new Set<string>();
  let expanded = 0;
  for (const entry of directory) {
    if (!want(entry.name)) continue;
    const claimed = Math.max(entry.size, entry.compressedSize);
    if (claimed > MAX_DOCUMENT_ARCHIVE_ENTRY_BYTES) {
      throw new ZipLimitError(`Archive entry ${entry.name} expands beyond the size limit.`);
    }
    expanded += claimed;
    if (expanded > MAX_DOCUMENT_ARCHIVE_EXPANDED_BYTES) {
      throw new ZipLimitError("Archive expands beyond the total size limit.");
    }
    admitted.add(entry.name);
  }
  const files = unzipSync(data, { filter: (file) => admitted.has(file.name) });
  return {
    names: directory.map((entry) => entry.name),
    text: (name) => {
      const entry = files[name];
      return entry ? strFromU8(entry) : null;
    },
    bytes: (name) => files[name] ?? null
  };
}

/** Resolve a relationship target relative to the part that references it. */
export function resolvePartPath(fromPart: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const base = fromPart.split("/").slice(0, -1);
  for (const segment of target.split("/")) {
    if (segment === "..") base.pop();
    else if (segment !== "." && segment !== "") base.push(segment);
  }
  return base.join("/");
}

/** `<part dir>/_rels/<part name>.rels` for a part. */
export function relsPathFor(part: string): string {
  const parts = part.split("/");
  const file = parts.pop()!;
  return [...parts, "_rels", `${file}.rels`].join("/");
}
