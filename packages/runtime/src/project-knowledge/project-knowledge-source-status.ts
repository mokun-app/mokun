/**
 * Per-source view of the knowledge index: which folder holds how many files,
 * when it was last read and which of its files failed. The index status alone
 * is one sum over every source, so a failure could not be told apart by folder
 * (Customize › Index lists this breakdown).
 */

import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import type {
  ProjectKnowledgeFileStats,
  ProjectKnowledgeSource,
  ProjectKnowledgeSourceBreakdown,
  ProjectKnowledgeStatus
} from "./project-knowledge-types.js";
import { rowsOf } from "../utils/sqlite-file.js";

export const MAX_SOURCE_ERRORS = 5; // @provenance cap

interface FileRow {
  id: string;
  path: string;
  indexed_at: number;
  error: string | null;
}

function emptyStats(): ProjectKnowledgeFileStats {
  return { fileCount: 0, chunkCount: 0, lastIndexedAt: null, errorCount: 0, errors: [] };
}

function addRow(stats: ProjectKnowledgeFileStats, row: FileRow, chunks: number): void {
  if (row.error) {
    stats.errorCount += 1;
    return;
  }
  stats.fileCount += 1;
  stats.chunkCount += chunks;
  if (stats.lastIndexedAt === null || row.indexed_at > stats.lastIndexedAt) {
    stats.lastIndexedAt = row.indexed_at;
  }
}

/** Most specific source owning `filePath` (same rule as `resolveCandidateForPath`). */
export function owningSource(filePath: string, roots: readonly string[]): number {
  let best = -1;
  for (let i = 0; i < roots.length; i++) {
    const root = roots[i]!;
    const relative = path.relative(root, filePath);
    if (relative.startsWith("..") || path.isAbsolute(relative)) continue;
    if (best === -1 || root.length > roots[best]!.length) best = i;
  }
  return best;
}

/** Sources with one entry per resolved folder (first wins). */
export function uniqueKnowledgeSources(
  sources: readonly ProjectKnowledgeSource[]
): ProjectKnowledgeSource[] {
  return sources.filter(
    (source, index) =>
      sources.findIndex((other) => path.resolve(other.path) === path.resolve(source.path)) === index
  );
}

/**
 * Owner of each file, found once per directory: the files of a folder share
 * their owner, so the path arithmetic costs one resolve per directory instead
 * of one per file. A source that is a single file owns exactly that path.
 */
function ownerResolver(roots: readonly string[]): (filePath: string) => number {
  const byFile = new Map(roots.map((root, index) => [root, index] as const));
  const byDirectory = new Map<string, number>();
  return (filePath) => {
    const exact = byFile.get(filePath);
    if (exact !== undefined) return exact;
    const directory = path.dirname(filePath);
    let owner = byDirectory.get(directory);
    if (owner === undefined) {
      owner = owningSource(path.join(path.resolve(directory), "child"), roots);
      byDirectory.set(directory, owner);
    }
    return owner;
  };
}

/** The index in total: files and chunks, when it last read a file, and the latest failure. */
export function readKnowledgeCounts(
  db: DatabaseSync
): Pick<ProjectKnowledgeStatus, "fileCount" | "chunkCount" | "lastIndexedAt" | "lastError"> {
  const fileRow = db
    .prepare(
      "SELECT COUNT(*) AS count, MAX(indexed_at) AS last_indexed_at FROM project_knowledge_files WHERE error IS NULL"
    )
    .get() as { count: number; last_indexed_at: number | null };
  const chunkRow = db.prepare("SELECT COUNT(*) AS count FROM project_knowledge_chunks").get() as {
    count: number;
  };
  const errorRow = db
    .prepare(
      "SELECT error FROM project_knowledge_files WHERE error IS NOT NULL ORDER BY indexed_at DESC LIMIT 1"
    )
    .get() as { error: string } | undefined;
  return {
    fileCount: fileRow.count,
    chunkCount: chunkRow.count,
    lastIndexedAt: fileRow.last_indexed_at ?? null,
    lastError: errorRow?.error ?? null
  };
}

export function summarizeKnowledgeSources(
  db: DatabaseSync,
  sources: readonly ProjectKnowledgeSource[]
): ProjectKnowledgeSourceBreakdown {
  const unique = uniqueKnowledgeSources(sources);
  const roots = unique.map((source) => path.resolve(source.path));
  const perSource = unique.map(() => emptyStats());
  const other = emptyStats();
  const ownerOf = ownerResolver(roots);

  const chunkCounts = new Map<string, number>();
  const counts = db
    .prepare("SELECT file_id, COUNT(*) AS n FROM project_knowledge_chunks GROUP BY file_id")
    .all() as Array<{ file_id: string; n: number }>;
  for (const { file_id: fileId, n } of counts) chunkCounts.set(fileId, n);
  const rows = rowsOf<FileRow>(
    db.prepare("SELECT id, path, indexed_at, error FROM project_knowledge_files")
  );
  const failed: Array<{ stats: ProjectKnowledgeFileStats; row: FileRow }> = [];
  for (const row of rows) {
    const owner = ownerOf(row.path);
    const stats = owner === -1 ? other : perSource[owner]!;
    addRow(stats, row, chunkCounts.get(row.id) ?? 0);
    if (row.error) failed.push({ stats, row });
  }
  // The most recent failures of each source: sorting the few failed files is cheaper than ordering them all.
  failed.sort((a, b) => b.row.indexed_at - a.row.indexed_at);
  for (const { stats, row } of failed) {
    if (stats.errors.length < MAX_SOURCE_ERRORS) {
      stats.errors.push({ path: row.path, error: row.error! });
    }
  }

  return {
    sources: unique.map((source, i) => ({
      path: roots[i]!,
      label: source.label ?? path.basename(roots[i]!),
      kind: source.kind,
      ...perSource[i]!
    })),
    other: other.fileCount + other.errorCount > 0 ? other : null
  };
}
