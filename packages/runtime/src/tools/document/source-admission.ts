/**
 * Shared admission boundary for uploaded documents.
 *
 * Extension selects a decoder only after cheap host-side facts have proved
 * that the source is bounded and has the expected container signature. ZIP
 * containers are also inventoried before an Office/EPUB parser expands them,
 * closing decompression-bomb and extension-spoofing paths for every consumer.
 */

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, open, readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";

import { SOURCE_TEXT_EXTENSIONS } from "../../symbols/source-languages.js";
import { looksBinary } from "../workspace-read/utils.js";
import type { DocumentSourceFacts } from "./types.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import {
  MAX_DOCUMENT_ARCHIVE_ENTRIES,
  MAX_DOCUMENT_ARCHIVE_ENTRY_BYTES,
  MAX_DOCUMENT_ARCHIVE_EXPANDED_BYTES,
  MAX_DOCUMENT_SOURCE_BYTES
} from "./archive-limits.js";
import { inventoryZip, readZipFileBytes } from "./zip-archive.js";

export {
  MAX_DOCUMENT_ARCHIVE_ENTRIES,
  MAX_DOCUMENT_ARCHIVE_ENTRY_BYTES,
  MAX_DOCUMENT_ARCHIVE_EXPANDED_BYTES,
  MAX_DOCUMENT_SOURCE_BYTES
};

export class DocumentSourceAdmissionError extends Error {
  constructor(
    message: string,
    readonly code:
      | "source_not_regular"
      | "source_too_large"
      | "type_mismatch"
      | "unsafe_archive"
      | "unsafe_package"
      | "protected",
    readonly safeToRetain: boolean,
    readonly source?: DocumentSourceFacts
  ) {
    super(message);
    this.name = "DocumentSourceAdmissionError";
  }
}

export const DIRECT_TEXT_DOCUMENT_EXTENSIONS = new Set([
  "md",
  "markdown",
  "txt",
  "text",
  "log",
  "csv",
  "tsv",
  "json",
  "jsonl",
  "ndjson",
  "xml",
  "html",
  "htm",
  "svg", // XML text the model can read
  "yaml",
  "yml",
  "toml",
  "ini",
  "cfg",
  "conf",
  "env", // `.env` files, read as plain text
  // Source and style-sheet text: the shared language table.
  ...SOURCE_TEXT_EXTENSIONS
]);

const ZIP_CONTAINER_EXTENSIONS = new Set([
  ".docx",
  ".pptx",
  ".xlsx",
  ".odt",
  ".odp",
  ".ods",
  ".epub"
]);
const OLE_CONTAINER_EXTENSIONS = new Set([".doc", ".ppt", ".xls"]);

function startsWith(bytes: Buffer, signature: readonly number[]): boolean {
  return signature.every((value, index) => bytes[index] === value);
}

function hasZipSignature(bytes: Buffer): boolean {
  return (
    startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) ||
    startsWith(bytes, [0x50, 0x4b, 0x05, 0x06]) ||
    startsWith(bytes, [0x50, 0x4b, 0x07, 0x08])
  );
}

function hasExpectedSignature(ext: string, bytes: Buffer): boolean {
  if (ZIP_CONTAINER_EXTENSIONS.has(ext)) return hasZipSignature(bytes);
  if (OLE_CONTAINER_EXTENSIONS.has(ext)) {
    return startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  }
  if (ext === ".pdf") return bytes.subarray(0, 5).toString("ascii") === "%PDF-";
  if (ext === ".rtf") return bytes.subarray(0, 5).toString("ascii") === "{\\rtf";
  if (ext === ".png") return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47]);
  if (ext === ".jpg" || ext === ".jpeg") return startsWith(bytes, [0xff, 0xd8, 0xff]);
  if (ext === ".gif") return bytes.subarray(0, 4).toString("ascii") === "GIF8";
  if (ext === ".bmp") return bytes.subarray(0, 2).toString("ascii") === "BM";
  if (ext === ".tif" || ext === ".tiff") {
    return (
      startsWith(bytes, [0x49, 0x49, 0x2a, 0x00]) || startsWith(bytes, [0x4d, 0x4d, 0x00, 0x2a])
    );
  }
  if (ext === ".webp") {
    return (
      bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
      bytes.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  if (ext === ".heic" || ext === ".heif") {
    return bytes.subarray(4, 8).toString("ascii") === "ftyp";
  }
  return true;
}

export function detectDocumentMediaType(bytes: Buffer): string {
  if (
    startsWith(bytes, [0xef, 0xbb, 0xbf]) ||
    startsWith(bytes, [0xff, 0xfe]) ||
    startsWith(bytes, [0xfe, 0xff])
  )
    return "text/plain";
  if (hasZipSignature(bytes)) return "application/zip";
  if (startsWith(bytes, [0x1f, 0x8b])) return "application/gzip";
  if (startsWith(bytes, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return "application/x-7z-compressed";
  if (bytes.subarray(0, 7).toString("ascii") === "Rar!\x1a\x07") return "application/vnd.rar";
  if (bytes.subarray(0, 5).toString("ascii") === "%PDF-") return "application/pdf";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) return "image/png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (bytes.subarray(0, 4).toString("ascii") === "GIF8") return "image/gif";
  if (bytes.subarray(0, 2).toString("ascii") === "BM") return "image/bmp";
  if (startsWith(bytes, [0x49, 0x49, 0x2a, 0x00]) || startsWith(bytes, [0x4d, 0x4d, 0x00, 0x2a]))
    return "image/tiff";
  if (
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  )
    return "image/webp";
  if (
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WAVE"
  )
    return "audio/wav";
  if (bytes.subarray(0, 4).toString("ascii") === "OggS") return "application/ogg";
  if (bytes.subarray(0, 3).toString("ascii") === "ID3" || startsWith(bytes, [0xff, 0xfb]))
    return "audio/mpeg";
  if (bytes.subarray(0, 16).toString("ascii") === "SQLite format 3\0")
    return "application/vnd.sqlite3";
  if (bytes.subarray(0, 4).toString("ascii") === "PAR1") return "application/vnd.apache.parquet";
  if (bytes.subarray(4, 8).toString("ascii") === "ftyp") return "video/mp4";
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))
    return "application/x-ole-storage";
  return looksBinary(bytes) ? "application/octet-stream" : "text/plain";
}

/** Streaming sha256 of a file — the content identity shared by admission and the attachment store. */
export async function hashFileSha256(filePath: string): Promise<string> {
  const hash = createHash("sha256");
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", resolve);
  });
  return hash.digest("hex");
}

export interface ArchiveInventory {
  entries: number;
  expandedBytes: number;
  largestEntryBytes: number;
  entryNames: string[];
}

/**
 * Package parts no reader may open: macros, ActiveX, OLE object packages
 * (which can wrap any file) and executables. Embedded OOXML data packages (the
 * workbook behind every Office chart) and images under `embeddings/` are data.
 */
export function isActiveArchiveEntry(name: string): boolean {
  if (/(?:^|\/)(?:vbaProject\.bin|vbaData\.xml|activeX\/)/i.test(name)) return true;
  if (/\.(?:exe|dll|dylib|so|js|vbs|bat|cmd|ps1)$/i.test(name)) return true;
  const embedded = /(?:^|\/)embeddings\/(.*)$/i.exec(name)?.[1];
  if (embedded === undefined || embedded === "") return false;
  return !/\.(?:xlsx|docx|pptx|png|jpe?g|gif|emf|wmf|svg|tiff?)$/i.test(embedded);
}

/**
 * Active parts are excluded, not fatal: the readers parse named XML parts
 * only and never open, expand or run an embedded object, so the document's
 * own text stays readable. The excluded names travel on the source facts and
 * surface as a limitation — a corporate deck with one embedded OLE object is
 * not a rejected file.
 */
export function activeArchiveParts(inventory: ArchiveInventory): string[] {
  return inventory.entryNames.filter(isActiveArchiveEntry);
}

export function assertArchiveInventoryWithinLimits(inventory: ArchiveInventory): void {
  assertArchiveInventoryResourceLimits(inventory);
  for (const name of inventory.entryNames) {
    const segments = name.split("/");
    if (name.startsWith("/") || segments.includes("..")) {
      throw new Error("Document archive contains an unsafe entry path.");
    }
    if (/\.(?:zip|7z|rar|tar|tgz|gz|bz2|xz)$/i.test(name)) {
      throw new Error("Document archive contains a nested archive.");
    }
  }
}

/** Resource-only guard used for listing a user archive without executing its contents. */
export function assertArchiveInventoryResourceLimits(inventory: ArchiveInventory): void {
  if (inventory.entries === 0) throw new Error("Document archive contains no readable entries.");
  if (inventory.entries > MAX_DOCUMENT_ARCHIVE_ENTRIES) {
    throw new Error(`Document archive has too many entries (${inventory.entries}).`);
  }
  if (inventory.largestEntryBytes > MAX_DOCUMENT_ARCHIVE_ENTRY_BYTES) {
    throw new Error("Document archive contains an oversized expanded entry.");
  }
  if (inventory.expandedBytes > MAX_DOCUMENT_ARCHIVE_EXPANDED_BYTES) {
    throw new Error("Document archive expands beyond the safe byte budget.");
  }
}

export function assertArchiveShapeForExtension(
  extension: string,
  inventory: ArchiveInventory
): void {
  const names = new Set(inventory.entryNames);
  const ext = extension.toLowerCase();
  const hasPrefix = (prefix: string, suffix: string): boolean =>
    inventory.entryNames.some((name) => name.startsWith(prefix) && name.endsWith(suffix));
  const matches =
    ext === ".docx"
      ? names.has("word/document.xml")
      : ext === ".pptx"
        ? names.has("ppt/presentation.xml") || hasPrefix("ppt/slides/slide", ".xml")
        : ext === ".xlsx"
          ? names.has("xl/workbook.xml") || hasPrefix("xl/worksheets/sheet", ".xml")
          : ext === ".odt" || ext === ".odp" || ext === ".ods"
            ? names.has("content.xml")
            : ext === ".epub"
              ? names.has("META-INF/container.xml")
              : true;
  if (!matches) throw new Error(`Document archive does not match its ${extension} container.`);
}

async function inspectArchive(filePath: string, extension: string): Promise<string[]> {
  let inventory: ArchiveInventory;
  try {
    inventory = inventoryZip(await readZipFileBytes(filePath));
  } catch (error) {
    throw new Error(
      `Document archive could not be safely inspected: ${unknownErrorMessage(error)}`
    );
  }
  assertArchiveInventoryWithinLimits(inventory);
  assertArchiveShapeForExtension(extension, inventory);
  return activeArchiveParts(inventory);
}

const OLE_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] as const;
const OOXML_EXTENSIONS = new Set([".docx", ".pptx", ".xlsx"]);

/**
 * An OOXML name over an OLE compound file is almost always protection, not
 * spoofing: Office stores password- and sensitivity-label (IRM) encrypted
 * documents as a compound file whose `EncryptedPackage` stream holds the real
 * ZIP. Name that cause instead of a generic type mismatch.
 */
export function describeOoxmlOverOle(extension: string, bytes: Buffer): string | null {
  if (!OOXML_EXTENSIONS.has(extension) || !startsWith(bytes, OLE_SIGNATURE)) return null;
  const encrypted = bytes.includes(Buffer.from("EncryptedPackage", "utf16le"));
  if (encrypted) {
    return "Document is encrypted (password or sensitivity-label protection). Mokun cannot read protected content — open it in Office and save an unprotected copy if it should be searchable.";
  }
  const legacy = extension === ".docx" ? ".doc" : extension === ".pptx" ? ".ppt" : ".xls";
  return `Document is an older binary Office file (${legacy}) saved under a ${extension} name. Save it again as ${extension} in Office to make it readable.`;
}

async function inspectRtfdPackage(root: string): Promise<void> {
  let entries = 0;
  let totalBytes = 0;
  const pending = [root];
  while (pending.length > 0) {
    const current = pending.pop()!;
    for (const name of await readdir(current)) {
      const candidate = path.join(current, name);
      const info = await lstat(candidate);
      entries += 1;
      if (entries > MAX_DOCUMENT_ARCHIVE_ENTRIES) {
        throw new Error(`Document package has too many entries (${entries}).`);
      }
      if (info.isSymbolicLink()) {
        throw new Error("Document package contains a symbolic link.");
      }
      if (info.isDirectory()) {
        pending.push(candidate);
        continue;
      }
      if (!info.isFile()) throw new Error("Document package contains an unsupported entry.");
      if (info.size > MAX_DOCUMENT_ARCHIVE_ENTRY_BYTES) {
        throw new Error("Document package contains an oversized entry.");
      }
      totalBytes += info.size;
      if (totalBytes > MAX_DOCUMENT_SOURCE_BYTES) {
        throw new Error("Document package exceeds the source byte safety limit.");
      }
    }
  }
}

/** Validate source size, claimed file kind, and compressed-container bounds. */
export async function assertDocumentSourceAdmissible(
  filePath: string
): Promise<DocumentSourceFacts> {
  const info = await stat(filePath);
  const ext = path.extname(filePath).toLowerCase();
  if (info.isDirectory() && ext === ".rtfd") {
    await inspectRtfdPackage(filePath);
    return {
      declaredExtension: ext,
      detectedMediaType: "application/rtfd",
      sourceBytes: 0
    };
  }
  if (!info.isFile()) {
    throw new DocumentSourceAdmissionError(
      "Document source is not a regular file.",
      "source_not_regular",
      false
    );
  }
  if (info.size > MAX_DOCUMENT_SOURCE_BYTES) {
    throw new DocumentSourceAdmissionError(
      `Document source exceeds the ${MAX_DOCUMENT_SOURCE_BYTES}-byte safety limit.`,
      "source_too_large",
      false
    );
  }
  const head = Buffer.alloc(4096);
  const handle = await open(filePath, "r");
  let bytesRead = 0;
  try {
    ({ bytesRead } = await handle.read(head, 0, head.length, 0));
  } finally {
    await handle.close();
  }
  const sourceHead = head.subarray(0, bytesRead);
  const detectedMediaType = detectDocumentMediaType(sourceHead);
  const source: DocumentSourceFacts = {
    declaredExtension: ext,
    detectedMediaType,
    sourceBytes: info.size,
    sourceHash: await hashFileSha256(filePath)
  };
  if (!hasExpectedSignature(ext, sourceHead)) {
    // The CFB directory can sit anywhere in the file; the source is bounded by the size check above.
    const protectedCause =
      OOXML_EXTENSIONS.has(ext) && startsWith(sourceHead, OLE_SIGNATURE)
        ? describeOoxmlOverOle(ext, await readFile(filePath))
        : null;
    if (protectedCause) {
      throw new DocumentSourceAdmissionError(protectedCause, "protected", true, source);
    }
    throw new DocumentSourceAdmissionError(
      `Document content does not match its ${ext || "declared"} file type.`,
      "type_mismatch",
      true,
      source
    );
  }
  if (DIRECT_TEXT_DOCUMENT_EXTENSIONS.has(ext.slice(1)) && detectedMediaType !== "text/plain") {
    throw new DocumentSourceAdmissionError(
      `Document content is ${detectedMediaType}, not readable ${ext} text.`,
      "type_mismatch",
      true,
      source
    );
  }
  if (ZIP_CONTAINER_EXTENSIONS.has(ext)) {
    try {
      const excluded = await inspectArchive(filePath, ext);
      if (excluded.length > 0) source.excludedParts = excluded;
    } catch (error) {
      throw new DocumentSourceAdmissionError(unknownErrorMessage(error), "unsafe_archive", false);
    }
  }
  return source;
}
