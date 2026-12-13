/**
 * In-process ZIP inspection and single-entry reads for the document tools.
 *
 * One reader on every platform (no `unzip` spawn, which stock Windows lacks).
 * Sizes come from the central directory and are judged before anything is
 * inflated; an entry is inflated incrementally and the output is cut off at
 * the byte limit, so a directory that understates a bomb's real size cannot
 * make a read allocate more than the cap.
 */

import { readFile, stat } from "node:fs/promises";

import { Inflate } from "fflate";

import { MAX_DOCUMENT_SOURCE_BYTES } from "./archive-limits.js";
import { readZipDirectory, ZipLimitError, type ZipDirectoryEntry } from "./zip-read.js";

export interface ZipInventory {
  /** Directory rows including folders, as a listing counts them. */
  entries: number;
  expandedBytes: number;
  largestEntryBytes: number;
  /** Backslashes normalized to `/`. */
  entryNames: string[];
  directory: ZipDirectoryEntry[];
}

const METHOD_STORED = 0; // @provenance external ZIP APPNOTE: compression method "stored"
const METHOD_DEFLATE = 8; // @provenance external ZIP APPNOTE: compression method "deflated"
const INFLATE_STEP_BYTES = 4096; // @provenance derived deflate cannot exceed ~1032:1, so one step yields at most ~4 MB before the cap is checked

/** The archive's bytes, refusing a file past the source admission cap before reading it. */
export async function readZipFileBytes(filePath: string): Promise<Uint8Array> {
  const info = await stat(filePath);
  if (info.size > MAX_DOCUMENT_SOURCE_BYTES) {
    throw new ZipLimitError(`Archive exceeds the ${MAX_DOCUMENT_SOURCE_BYTES}-byte safety limit.`);
  }
  return new Uint8Array(await readFile(filePath));
}

export function inventoryZip(data: Uint8Array): ZipInventory {
  const directory = readZipDirectory(data);
  let expandedBytes = 0;
  let largestEntryBytes = 0;
  for (const entry of directory) {
    expandedBytes += entry.size;
    largestEntryBytes = Math.max(largestEntryBytes, entry.size);
  }
  return {
    entries: directory.length,
    expandedBytes,
    largestEntryBytes,
    entryNames: directory.map((entry) => entry.name.replace(/\\/g, "/")),
    directory
  };
}

/** One entry's bytes; refuses before inflating when the directory claims more than `maxBytes`, and stops inflating at the claim. */
export function readZipEntryBytes(
  data: Uint8Array,
  entry: ZipDirectoryEntry,
  maxBytes: number
): Uint8Array {
  if (entry.encrypted) throw new ZipLimitError(`Archive entry ${entry.name} is encrypted.`);
  if (entry.size > maxBytes) {
    throw new ZipLimitError(`Archive entry ${entry.name} expands beyond the size limit.`);
  }
  const packed = data.subarray(entry.dataStart, entry.dataStart + entry.compressedSize);
  if (entry.method === METHOD_STORED) return packed;
  if (entry.method !== METHOD_DEFLATE) {
    throw new ZipLimitError(`Archive entry ${entry.name} uses an unsupported compression method.`);
  }
  const out = new Uint8Array(entry.size);
  let written = 0;
  let overflow = false;
  const inflate = new Inflate((chunk) => {
    if (written + chunk.length > out.length) {
      overflow = true;
      return;
    }
    out.set(chunk, written);
    written += chunk.length;
  });
  for (let at = 0; at < packed.length && !overflow; at += INFLATE_STEP_BYTES) {
    const end = Math.min(at + INFLATE_STEP_BYTES, packed.length);
    inflate.push(packed.subarray(at, end), end === packed.length);
  }
  if (overflow || written !== entry.size) {
    throw new ZipLimitError(`Archive entry ${entry.name} does not match its declared size.`);
  }
  return out;
}

/** The named entry's bytes, or null when the archive has no such file. */
export async function readZipFileEntry(
  filePath: string,
  entryName: string,
  maxBytes: number
): Promise<Uint8Array | null> {
  const data = await readZipFileBytes(filePath);
  const entry = readZipDirectory(data).find(
    (candidate) => candidate.name.replace(/\\/g, "/") === entryName
  );
  return entry ? readZipEntryBytes(data, entry, maxBytes) : null;
}
