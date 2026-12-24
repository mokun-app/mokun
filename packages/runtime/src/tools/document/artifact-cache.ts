/**
 * The ONE document artifact cache:
 * attachments, workspace_read, workspace_search and knowledge sync share it.
 *
 * Keyed by (realpath, size, mtime, extractor version, variant) — an edited
 * file is a new key, an unchanged one is never re-extracted. Two tiers: a
 * bounded in-memory LRU and an optional on-disk tier (gzip JSON, bounded,
 * configured by the host — off in tests) so a folder of hundreds of
 * documents extracted once by the indexer stays searchable without
 * re-extraction. Concurrent requests for the same key share one extraction.
 *
 * Variants: `full` (with OCR of scanned pages) and `text` (text layers only —
 * what a lexical search may compute on demand without running OCR).
 */

import { createHash } from "node:crypto";
import { createWriteStream, mkdirSync } from "node:fs";
import { readdir, readFile, realpath, rm, stat } from "node:fs/promises";
import path from "node:path";
import { once } from "node:events";
import { pipeline } from "node:stream/promises";
import { createGzip, gunzipSync } from "node:zlib";

import { CooperativeSlice, STEPS_PER_CLOCK_READ } from "../../utils/cooperative-slice.js";
import { jsonPieces } from "../../utils/json-pieces.js";
import { toolCallAborted } from "../../utils/tool-call-context.js";
import type { DocumentArtifact } from "./types.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";

export const DOCUMENT_EXTRACTOR_VERSION = 3; // @provenance contract part of the cache key: entries written by another extractor version are never reused
export type ArtifactVariant = "full" | "text";

const MAX_ENTRIES = 48; // @provenance cap
const MAX_TOTAL_CHARS = 48 * 1024 * 1024; // @provenance cap
const DEFAULT_DISK_BYTES = 512 * 1024 * 1024; // @provenance cap
const PRUNE_EVERY_WRITES = 64; // @provenance design pruneDisk lists every shard, so it runs once per this many writes

const entries = new Map<string, DocumentArtifact>();
const inflight = new Map<string, Promise<DocumentArtifact>>();
let totalChars = 0;
let disk: { dir: string; maxBytes: number } | null = null;
let writesSincePrune = 0;
/** Folders of incognito chats: what is extracted from a file inside one stays in memory. */
const memoryOnlyRoots = new Set<string>();

/** Keep documents under `root` (an incognito chat's session folder) out of the disk tier. */
export function keepDocumentsOffDisk(root: string): void {
  memoryOnlyRoots.add(root);
}

function memoryOnly(key: string): boolean {
  for (const root of memoryOnlyRoots) if (key.startsWith(root + path.sep)) return true;
  return false;
}

/** Host wiring: enable the on-disk tier (e.g. under the app's config dir). */
export function configureDocumentArtifactDiskCache(
  config: { dir: string; maxBytes?: number } | null
): void {
  if (!config) {
    disk = null;
    return;
  }
  mkdirSync(config.dir, { recursive: true });
  disk = { dir: config.dir, maxBytes: config.maxBytes ?? DEFAULT_DISK_BYTES };
}

function evict(): void {
  while (entries.size > MAX_ENTRIES || totalChars > MAX_TOTAL_CHARS) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    totalChars -= entries.get(oldest)?.charCount ?? 0;
    entries.delete(oldest);
  }
}

function remember(key: string, artifact: DocumentArtifact): void {
  if (entries.has(key)) return;
  entries.set(key, artifact);
  totalChars += artifact.charCount;
  evict();
}

export async function documentCacheKey(
  filePath: string,
  variant: ArtifactVariant = "full"
): Promise<string> {
  const real = await realpath(filePath);
  const info = await stat(real);
  return `${real}|${info.size}|${Math.floor(info.mtimeMs)}|v${DOCUMENT_EXTRACTOR_VERSION}|${variant}`;
}

function diskPath(key: string): string | null {
  if (!disk || memoryOnly(key)) return null;
  const digest = createHash("sha1").update(key).digest("hex");
  return path.join(disk.dir, digest.slice(0, 2), `${digest}.json.gz`);
}

async function readDisk(key: string): Promise<DocumentArtifact | null> {
  const file = diskPath(key);
  if (!file) return null;
  try {
    const parsed = JSON.parse(gunzipSync(await readFile(file)).toString("utf8")) as {
      key?: string;
      artifact?: DocumentArtifact;
    };
    return parsed.key === key && parsed.artifact ? parsed.artifact : null;
  } catch (error) {
    noteSuppressedError("artifact-cache.readDisk", error, "probe");
    return null;
  }
}

async function pruneDisk(): Promise<void> {
  if (!disk) return;
  const files: Array<{ file: string; size: number; mtime: number }> = [];
  for (const shard of await readdir(disk.dir).catch((error: unknown) => {
    noteSuppressedError("artifact-cache.pruneDisk", error, "probe");
    return [] as string[];
  })) {
    const dir = path.join(disk.dir, shard);
    for (const name of await readdir(dir).catch((error: unknown) => {
      noteSuppressedError("artifact-cache.pruneDisk-2", error, "probe");
      return [] as string[];
    })) {
      const file = path.join(dir, name);
      const info = await stat(file).catch((error: unknown) => {
        noteSuppressedError("artifact-cache.pruneDisk-3", error, "probe");
        return null;
      });
      if (info?.isFile()) files.push({ file, size: info.size, mtime: info.mtimeMs });
    }
  }
  let total = files.reduce((sum, entry) => sum + entry.size, 0);
  for (const entry of files.sort((a, b) => a.mtime - b.mtime)) {
    if (total <= disk.maxBytes) break;
    await rm(entry.file, { force: true });
    total -= entry.size;
  }
}

/**
 * Pieces of the entry go through a gzip stream as they are made: the artifact
 * of a large file is tens of megabytes of JSON, and neither stringifying nor
 * compressing it in one call may hold the event loop.
 */
async function writeDiskEntry(
  file: string,
  key: string,
  artifact: DocumentArtifact
): Promise<void> {
  mkdirSync(path.dirname(file), { recursive: true });
  const gzip = createGzip();
  const slice = new CooperativeSlice();
  const produce = async (): Promise<void> => {
    for (const piece of jsonPieces({ key, artifact })) {
      if (!gzip.write(piece)) await once(gzip, "drain");
      if (slice.expired(STEPS_PER_CLOCK_READ)) await slice.yield();
    }
    gzip.end();
  };
  try {
    await Promise.all([pipeline(gzip, createWriteStream(file)), produce()]);
  } catch (error) {
    gzip.destroy();
    await rm(file, { force: true });
    throw error;
  }
}

function writeDisk(key: string, artifact: DocumentArtifact): void {
  const file = diskPath(key);
  if (!file) return;
  void (async () => {
    await writeDiskEntry(file, key, artifact);
    writesSincePrune += 1;
    if (writesSincePrune >= PRUNE_EVERY_WRITES) {
      writesSincePrune = 0;
      await pruneDisk();
    }
  })().catch((error: unknown) => {
    console.warn(`[document-cache] disk write failed: ${unknownErrorMessage(error)}`);
  });
}

/** A cached artifact for this exact variant, or null — never extracts. */
export async function peekDocumentArtifact(
  filePath: string,
  variant: ArtifactVariant = "full"
): Promise<DocumentArtifact | null> {
  const key = await documentCacheKey(filePath, variant);
  const hit = entries.get(key);
  if (hit) return hit;
  const stored = await readDisk(key);
  if (stored) remember(key, stored);
  return stored;
}

/** Cached artifact for `filePath`, extracting with `extract` on a miss. */
export async function cachedDocumentArtifact(
  filePath: string,
  extract: (filePath: string) => Promise<DocumentArtifact>,
  variant: ArtifactVariant = "full"
): Promise<DocumentArtifact> {
  const key = await documentCacheKey(filePath, variant);
  const hit = entries.get(key);
  if (hit) {
    entries.delete(key);
    entries.set(key, hit);
    return hit;
  }
  const pending = inflight.get(key);
  if (pending) return pending;
  const job = (async () => {
    const stored = await readDisk(key);
    if (stored) {
      remember(key, stored);
      return stored;
    }
    const artifact = await extract(filePath);
    // Failed / unavailable extractions are not cached: the cause may be transient.
    // Neither is one the running tool call cancelled: its helpers (OCR,
    // converters) were stopped and the extractors read that as "no text".
    if (
      artifact.extractionOutcome !== "unavailable" &&
      artifact.extractionOutcome !== "failed" &&
      !toolCallAborted()
    ) {
      remember(key, artifact);
      writeDisk(key, artifact);
    }
    return artifact;
  })().finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

/** Tests only. */
export function clearDocumentArtifactCache(): void {
  entries.clear();
  inflight.clear();
  totalChars = 0;
}
