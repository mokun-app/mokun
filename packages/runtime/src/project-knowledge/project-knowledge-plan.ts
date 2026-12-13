/**
 * What indexing a folder would involve, before anyone attaches it: the files
 * the real walk would admit (same rule, same cap), what stays online-only, and
 * rough time and disk figures. Reads no file content, so planning a cloud
 * folder downloads nothing.
 */

import { stat } from "node:fs/promises";
import path from "node:path";

import {
  DEFAULT_MAX_DEPTH,
  DEFAULT_MAX_FILE_BYTES,
  DEFAULT_MAX_FILES,
  embedsChunksOf
} from "./project-knowledge-helpers.js";
import {
  DOCUMENT_CHUNKS_PER_SECOND,
  type EmbeddingDevice
} from "../embeddings/embedding-policy.js";
import { walkKnowledgeSources } from "./project-knowledge-walk.js";

export interface FolderIndexPlan {
  /** The resolved folder. */
  path: string;
  /** Files that would be indexed, after the cap. */
  files: number;
  /** Their logical size on disk. */
  sizeBytes: number;
  /** More admissible files exist than `maxFiles`. */
  truncated: boolean;
  maxFiles: number;
  /** Online-only placeholders: skipped, never downloaded. */
  cloudOnlyFiles: number;
  cloudOnlyBytes: number;
  /** The path lies in a cloud-sync location. */
  cloudFolder: boolean;
  /** Rough wall time of the first index; null = cannot estimate (the runtime always can). */
  estimatedSeconds: number | null;
  /** Rough on-disk growth of the index. */
  estimatedIndexBytes: number;
  /** Rows under this path already in the index. */
  alreadyIndexedFiles: number;
}

export interface FolderIndexPlanOptions {
  /** The cap of the index that would take the folder (default: the index default). */
  maxFiles?: number;
  alreadyIndexedFiles?: number;
  /**
   * Where vectors would be computed (`LocalEmbeddingProvider.preferredDevice`),
   * `null` when meaning search is off. Unknown counts as the slower device, so
   * the estimate errs long.
   */
  embedDevice?: EmbeddingDevice | null;
}

/**
 * Rough constants, good to a factor of two at best. Chunk density comes from
 * one real folder (1,638 files, 4.2 GB of source -> 165,775 chunks), the
 * embedding rate per device from `DOCUMENT_CHUNKS_PER_SECOND`, and only the
 * files whose chunks get a vector (`embedsChunksOf`) pay for it; the per-file
 * read cost is an estimate. The index size per chunk is measured on the
 * synthetic real-pipeline corpus (28,702 chunks, all vectors) after migration
 * to schema v5: 204.8 MB, 4.2 KB of it the vector. That corpus has longer
 * chunks than the real folder, so the figure errs on the large side.
 * Chunk density depends on the mix of formats (scanned PDFs and slide decks
 * are heavy, plain text is light), so the UI shows these as "about", never as
 * a promise.
 * @provenance measured
 */
const CHUNKS_PER_SOURCE_BYTE = 165_775 / 4.2e9;
const MIN_CHUNKS_PER_FILE = 2;
// @provenance measured
const INDEX_BYTES_PER_CHUNK = 204_828_672 / 28_702;
// @provenance measured
const VECTOR_BYTES_PER_CHUNK = 4_200;
// @provenance design
const READ_SECONDS_PER_FILE = 0.15;

export interface FolderIndexSize {
  files: number;
  sizeBytes: number;
  /** The part of `sizeBytes` in files whose chunks get a vector. */
  embeddedBytes: number;
  embedDevice: EmbeddingDevice | null;
}

export function estimateFolderIndex({
  files,
  sizeBytes,
  embeddedBytes,
  embedDevice
}: FolderIndexSize): { estimatedSeconds: number; estimatedIndexBytes: number } {
  if (files === 0) return { estimatedSeconds: 0, estimatedIndexBytes: 0 };
  const chunks = Math.max(files * MIN_CHUNKS_PER_FILE, sizeBytes * CHUNKS_PER_SOURCE_BYTE);
  const embedded =
    embedDevice === null ? 0 : chunks * (sizeBytes > 0 ? embeddedBytes / sizeBytes : 1);
  const embedSeconds =
    embedDevice === null ? 0 : embedded / DOCUMENT_CHUNKS_PER_SECOND[embedDevice];
  return {
    estimatedSeconds: Math.round(files * READ_SECONDS_PER_FILE + embedSeconds),
    estimatedIndexBytes: Math.round(
      chunks * (INDEX_BYTES_PER_CHUNK - VECTOR_BYTES_PER_CHUNK) + embedded * VECTOR_BYTES_PER_CHUNK
    )
  };
}

/** Product and folder names of the sync clients whose folders hold online-only files. */
const CLOUD_PARENT_PAIRS = [
  ["library", "cloudstorage"],
  ["library", "mobile documents"]
] as const;

/** `p` lies in a cloud-sync location: a File Provider / iCloud folder, or a OneDrive, Dropbox or Google Drive root. */
export function isCloudSyncPath(p: string): boolean {
  const segments = p
    .split(/[\\/]+/u)
    .filter(Boolean)
    .map((segment) => segment.toLowerCase());
  return segments.some((segment, index) => {
    if (
      segment.startsWith("onedrive") ||
      segment.startsWith("dropbox") ||
      segment.startsWith("google drive") ||
      segment === "my drive"
    ) {
      return true;
    }
    const next = segments[index + 1];
    return CLOUD_PARENT_PAIRS.some(([parent, child]) => segment === parent && next === child);
  });
}

export async function planFolderIndex(
  folder: string,
  options: FolderIndexPlanOptions
): Promise<FolderIndexPlan> {
  const root = path.resolve(folder);
  const maxFiles = options.maxFiles ?? DEFAULT_MAX_FILES;
  await stat(root);
  // A granted folder is indexed as a read-only source.
  const walk = await walkKnowledgeSources([{ path: root, kind: "read-only" }], {
    maxFiles,
    maxDepth: DEFAULT_MAX_DEPTH,
    maxFileBytes: DEFAULT_MAX_FILE_BYTES
  });
  return {
    path: root,
    files: walk.candidates.length,
    sizeBytes: walk.admittedBytes,
    truncated: walk.skipped.limitReached,
    maxFiles,
    cloudOnlyFiles: walk.skipped.cloudOnlyFiles,
    cloudOnlyBytes: walk.skipped.cloudOnlyBytes,
    cloudFolder: isCloudSyncPath(root),
    ...estimateFolderIndex({
      files: walk.candidates.length,
      sizeBytes: walk.admittedBytes,
      embeddedBytes: walk.candidates
        .filter((candidate) => embedsChunksOf(candidate.path, candidate.kind))
        .reduce((sum, candidate) => sum + (candidate.sizeBytes ?? 0), 0),
      embedDevice: options.embedDevice === undefined ? "cpu" : options.embedDevice
    }),
    alreadyIndexedFiles: options.alreadyIndexedFiles ?? 0
  };
}
