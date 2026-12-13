import { looksBinary } from "../workspace-read/utils.js";
import {
  MAX_DOCUMENT_ARCHIVE_ENTRY_BYTES,
  assertArchiveInventoryResourceLimits,
  assertDocumentSourceAdmissible
} from "./source-admission.js";
import { inventoryZip, readZipEntryBytes, readZipFileBytes } from "./zip-archive.js";
import type { ZipDirectoryEntry } from "./zip-read.js";

const MAX_ARCHIVE_TEXT_ENTRY_BYTES = 4 * 1024 * 1024; // @provenance cap
const MAX_ARCHIVE_LISTED_ENTRIES = 200; // @provenance cap

export interface ZipArchiveEntry {
  name: string;
  size: number;
  readableText: boolean;
  blockedReason?: string;
}

function entryBlockReason(name: string): string | undefined {
  const normalized = name.replace(/\\/g, "/");
  if (normalized.startsWith("/") || normalized.split("/").includes("..")) {
    return "unsafe_path";
  }
  if (/[*?[\]]/.test(normalized)) return "ambiguous_name";
  if (/\.(?:zip|7z|rar|tar|tgz|gz|bz2|xz)$/i.test(normalized)) return "nested_archive";
  if (
    /(?:^|\/)(?:vbaProject\.bin|activeX\/|embeddings\/)/i.test(normalized) ||
    /\.(?:exe|dll|dylib|so|vbs|bat|cmd|ps1|app)$/i.test(normalized)
  ) {
    return "active_content";
  }
  return undefined;
}

function toArchiveEntries(directory: readonly ZipDirectoryEntry[]): ZipArchiveEntry[] {
  const entries: ZipArchiveEntry[] = [];
  for (const row of directory) {
    const name = row.name.replace(/\\/g, "/");
    if (!name || name.endsWith("/")) continue;
    const blockedReason = entryBlockReason(name);
    entries.push({
      name,
      size: row.size,
      readableText: !blockedReason && row.size <= MAX_ARCHIVE_TEXT_ENTRY_BYTES,
      ...(blockedReason ? { blockedReason } : {})
    });
  }
  return entries;
}

async function inspectZip(filePath: string): Promise<{
  data: Uint8Array;
  directory: ZipDirectoryEntry[];
  entries: ZipArchiveEntry[];
  totalEntries: number;
  expandedBytes: number;
}> {
  const facts = await assertDocumentSourceAdmissible(filePath);
  if (facts.detectedMediaType !== "application/zip") {
    throw new Error(`Archive bytes are ${facts.detectedMediaType}, not application/zip.`);
  }
  const data = await readZipFileBytes(filePath);
  const inventory = inventoryZip(data);
  assertArchiveInventoryResourceLimits(inventory);
  return {
    data,
    directory: inventory.directory,
    entries: toArchiveEntries(inventory.directory),
    totalEntries: inventory.entries,
    expandedBytes: inventory.expandedBytes
  };
}

export async function listZipArchive(filePath: string): Promise<string> {
  const inventory = await inspectZip(filePath);
  const visible = inventory.entries.slice(0, MAX_ARCHIVE_LISTED_ENTRIES);
  return JSON.stringify({
    success: true,
    kind: "zip_archive_inventory",
    totalEntries: inventory.totalEntries,
    expandedBytes: inventory.expandedBytes,
    truncated: inventory.entries.length > visible.length,
    entries: visible
  });
}

export async function readZipArchiveTextEntry(
  filePath: string,
  requestedEntry: string
): Promise<string> {
  const entryName = requestedEntry.replace(/\\/g, "/").trim();
  if (!entryName) throw new Error("archive_entry must name one ZIP entry.");
  const inventory = await inspectZip(filePath);
  const entry = inventory.entries.find((candidate) => candidate.name === entryName);
  if (!entry) throw new Error(`ZIP entry not found: ${entryName}`);
  if (entry.blockedReason) {
    throw new Error(`ZIP entry is not readable (${entry.blockedReason}): ${entryName}`);
  }
  if (entry.size > MAX_ARCHIVE_TEXT_ENTRY_BYTES || entry.size > MAX_DOCUMENT_ARCHIVE_ENTRY_BYTES) {
    throw new Error(`ZIP entry exceeds the ${MAX_ARCHIVE_TEXT_ENTRY_BYTES}-byte text-read limit.`);
  }
  const row = inventory.directory.find(
    (candidate) => candidate.name.replace(/\\/g, "/") === entryName
  )!;
  if (row.symlink) throw new Error(`ZIP symlink entries are not readable: ${entryName}`);
  const bytes = readZipEntryBytes(inventory.data, row, MAX_ARCHIVE_TEXT_ENTRY_BYTES);
  if (looksBinary(Buffer.from(bytes.subarray(0, 4096)))) {
    throw new Error(`ZIP entry is binary and cannot be returned as text: ${entryName}`);
  }
  return `[ZIP text entry: ${entryName} — ${bytes.length} bytes]\n${Buffer.from(bytes).toString("utf8")}`;
}
