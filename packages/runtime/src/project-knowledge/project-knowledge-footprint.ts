/**
 * Disk footprint of the knowledge index: bytes per index family (`dbstat`),
 * the share each source causes, bytes of DB per MB of source text, and rows
 * that outlived their chunk. Read-only; the diagnose script prints the same
 * report for a database copy.
 */

import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { MAX_DOCUMENT_CHUNKS } from "./project-knowledge-document-chunks.js";
import { readKnowledgeFamilies } from "./project-knowledge-families.js";
import { owningSource, uniqueKnowledgeSources } from "./project-knowledge-source-status.js";
import type {
  KnowledgeAttributedFamily,
  KnowledgeFamilyBytes,
  KnowledgeFootprint,
  KnowledgeOrphans,
  KnowledgeSourceFootprint,
  ProjectKnowledgeSource,
  ProjectKnowledgeSourceKind
} from "./project-knowledge-types.js";
import { rowsOf } from "../utils/sqlite-file.js";

/**
 * Bytes in a mebibyte.
 * @provenance derived
 */
const MIB = 1024 * 1024;
const OTHER_LABEL = "(other)";

type Totals = Pick<
  KnowledgeSourceFootprint,
  | "fileCount"
  | "chunkCount"
  | "embeddedCount"
  | "sourceBytes"
  | "textBytes"
  | "vectorBytes"
  | "filesAtChunkCap"
>;

interface SourceGroup extends Totals {
  label: string;
  path: string | null;
  kind: ProjectKnowledgeSourceKind | null;
}

interface FileFootprintRow {
  id: string;
  path: string;
  label: string;
  source_kind: ProjectKnowledgeSourceKind;
  size_bytes: number;
  chunks: number;
  text_bytes: number;
}

function columnNames(db: DatabaseSync, table: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return new Set(rows.map((row) => row.name));
}

function scalar(db: DatabaseSync, sql: string): number {
  const row = db.prepare(sql).get() as Record<string, number | null> | undefined;
  return Number(Object.values(row ?? {})[0] ?? 0);
}

function readSchemaVersion(db: DatabaseSync): number | null {
  try {
    const row = db
      .prepare("SELECT value FROM project_knowledge_meta WHERE key = 'schema_version'")
      .get() as { value: string } | undefined;
    return row ? Number(row.value) : null;
  } catch (error) {
    noteSuppressedError("project-knowledge-footprint.schema-version", error, "probe");
    return null;
  }
}

/** Bytes of pages in use — three PRAGMAs, unlike the page scan of {@link readKnowledgeFamilies}. */
export function readLiveBytes(db: DatabaseSync): number {
  const pageSize = scalar(db, "PRAGMA page_size");
  return (scalar(db, "PRAGMA page_count") - scalar(db, "PRAGMA freelist_count")) * pageSize;
}

function emptyGroup(
  label: string,
  groupPath: string | null,
  kind: ProjectKnowledgeSourceKind | null
): SourceGroup {
  return {
    label,
    path: groupPath,
    kind,
    fileCount: 0,
    chunkCount: 0,
    embeddedCount: 0,
    sourceBytes: 0,
    textBytes: 0,
    vectorBytes: 0,
    filesAtChunkCap: 0
  };
}

function readFileRows(db: DatabaseSync): FileFootprintRow[] {
  return rowsOf<FileFootprintRow>(
    db.prepare(
      `SELECT f.id AS id, f.path AS path, f.label AS label, f.source_kind AS source_kind,
              f.size_bytes AS size_bytes, COUNT(c.id) AS chunks,
              COALESCE(SUM(length(CAST(c.title AS BLOB)) + length(CAST(c.text AS BLOB))), 0) AS text_bytes
       FROM project_knowledge_files f
       LEFT JOIN project_knowledge_chunks c ON c.file_id = f.id
       WHERE f.error IS NULL
       GROUP BY f.id`
    )
  );
}

/** Stored vector bytes per file; `vector` (blob) and `vector_json` (text) both count. */
function readVectorRows(db: DatabaseSync): Map<string, { count: number; bytes: number }> {
  const columns = columnNames(db, "project_knowledge_embeddings");
  const vectorColumns = ["vector", "vector_json"].filter((name) => columns.has(name));
  const bytes = vectorColumns.map((name) => `COALESCE(length(CAST(e.${name} AS BLOB)), 0)`);
  const rows = db
    .prepare(
      `SELECT c.file_id AS file_id, COUNT(*) AS n, SUM(${bytes.join(" + ") || "0"}) AS bytes
       FROM project_knowledge_embeddings e
       JOIN project_knowledge_chunks c ON c.id = e.chunk_id
       GROUP BY c.file_id`
    )
    .all() as Array<{ file_id: string; n: number; bytes: number }>;
  return new Map(rows.map((row) => [row.file_id, { count: row.n, bytes: row.bytes }]));
}

function firstSegment(label: string): string {
  return label.split(/[\\/]/)[0] || label;
}

function groupFiles(
  rows: readonly FileFootprintRow[],
  vectors: ReadonlyMap<string, { count: number; bytes: number }>,
  sources: readonly ProjectKnowledgeSource[] | undefined
): SourceGroup[] {
  const configured = sources ? uniqueKnowledgeSources(sources) : null;
  const roots = configured?.map((source) => path.resolve(source.path)) ?? [];
  const groups = new Map<string, SourceGroup>();
  const unowned = emptyGroup(OTHER_LABEL, null, null);
  configured?.forEach((source, i) => {
    const root = roots[i]!;
    groups.set(root, emptyGroup(source.label ?? path.basename(root), root, source.kind));
  });
  for (const row of rows) {
    let group: SourceGroup;
    if (configured) {
      const owner = owningSource(path.resolve(row.path), roots);
      group = owner === -1 ? unowned : groups.get(roots[owner]!)!;
    } else {
      const segment = firstSegment(row.label);
      const key = `${row.source_kind}\u0000${segment}`;
      group = groups.get(key) ?? emptyGroup(segment, null, row.source_kind);
      groups.set(key, group);
    }
    const vector = vectors.get(row.id);
    group.fileCount += 1;
    group.chunkCount += row.chunks;
    group.embeddedCount += vector?.count ?? 0;
    group.sourceBytes += row.size_bytes;
    group.textBytes += row.text_bytes;
    group.vectorBytes += vector?.bytes ?? 0;
    if (row.chunks >= MAX_DOCUMENT_CHUNKS) group.filesAtChunkCap += 1;
  }
  return [...groups.values(), ...(unowned.fileCount > 0 ? [unowned] : [])];
}

const ATTRIBUTED: ReadonlyArray<[KnowledgeAttributedFamily, "textBytes" | "vectorBytes"]> = [
  ["chunks", "textBytes"],
  ["wordFts", "textBytes"],
  ["trigram", "textBytes"],
  ["embeddings", "vectorBytes"]
];

function perMb(bytes: number, base: number): number | null {
  return base > 0 ? bytes / (base / MIB) : null;
}

/** Splits each family by the group's share of the driver it grows with (text, or vectors). */
function toFootprints(
  groups: readonly SourceGroup[],
  families: KnowledgeFamilyBytes | null
): KnowledgeSourceFootprint[] {
  const driverTotal = { textBytes: 0, vectorBytes: 0 };
  for (const group of groups) {
    driverTotal.textBytes += group.textBytes;
    driverTotal.vectorBytes += group.vectorBytes;
  }
  return groups.map((group) => {
    if (!families) {
      return {
        ...group,
        attributedBytes: null,
        attributedTotal: null,
        bytesPerMbText: null,
        bytesPerMbSource: null
      };
    }
    const attributedBytes = { embeddings: 0, chunks: 0, wordFts: 0, trigram: 0 };
    let attributedTotal = 0;
    for (const [family, driver] of ATTRIBUTED) {
      const total = driverTotal[driver];
      attributedBytes[family] = total > 0 ? (families[family] * group[driver]) / total : 0;
      attributedTotal += attributedBytes[family];
    }
    return {
      ...group,
      attributedBytes,
      attributedTotal,
      bytesPerMbText: perMb(attributedTotal, group.textBytes),
      bytesPerMbSource: perMb(attributedTotal, group.sourceBytes)
    };
  });
}

/** FTS rows key by an UNINDEXED `chunk_id` column or, contentless, by rowid = chunk id. */
function ftsKeyColumn(db: DatabaseSync, table: string): string | null {
  const columns = columnNames(db, table);
  if (columns.size === 0) return null;
  return columns.has("chunk_id") ? "chunk_id" : "rowid";
}

function ftsOrphans(db: DatabaseSync, table: string): { stray: number; missing: number } | null {
  const key = ftsKeyColumn(db, table);
  if (!key) return null;
  return {
    stray: scalar(
      db,
      `SELECT COUNT(*) FROM ${table} WHERE ${key} NOT IN (SELECT id FROM project_knowledge_chunks)`
    ),
    missing: scalar(
      db,
      `SELECT COUNT(*) FROM project_knowledge_chunks
       WHERE id NOT IN (SELECT ${key} FROM ${table} WHERE ${key} IS NOT NULL)`
    )
  };
}

function countOrphans(db: DatabaseSync): KnowledgeOrphans {
  const word = ftsOrphans(db, "project_knowledge_fts");
  const trigram = ftsOrphans(db, "project_knowledge_trigram");
  return {
    embeddingsWithoutChunk: scalar(
      db,
      `SELECT COUNT(*) FROM project_knowledge_embeddings
       WHERE chunk_id NOT IN (SELECT id FROM project_knowledge_chunks)`
    ),
    chunksWithoutFile: scalar(
      db,
      `SELECT COUNT(*) FROM project_knowledge_chunks
       WHERE file_id NOT IN (SELECT id FROM project_knowledge_files)`
    ),
    chunksWithoutFts: word?.missing ?? null,
    ftsWithoutChunk: word?.stray ?? null,
    trigramWithoutChunk: trigram?.stray ?? null
  };
}

/**
 * Bytes of DB per index family and per source. Without `sources`, files group
 * by `source_kind` and the first segment of their label; with them, the most
 * specific configured source owns a path and the rest land in an "(other)" row.
 */
export function measureKnowledgeFootprint(
  db: DatabaseSync,
  sources?: readonly ProjectKnowledgeSource[]
): KnowledgeFootprint {
  const pageSize = scalar(db, "PRAGMA page_size");
  const measured = readKnowledgeFamilies(db);
  const groups = groupFiles(readFileRows(db), readVectorRows(db), sources);
  return {
    fileBytes: scalar(db, "PRAGMA page_count") * pageSize,
    freeBytes: scalar(db, "PRAGMA freelist_count") * pageSize,
    schemaVersion: readSchemaVersion(db),
    families: measured?.families ?? null,
    tables: measured?.tables ?? null,
    sources: toFootprints(groups, measured?.families ?? null),
    orphans: countOrphans(db)
  };
}
