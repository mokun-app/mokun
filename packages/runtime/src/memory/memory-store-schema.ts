import { randomUUID } from "node:crypto";
import type { MemoryCategory, MemoryRecord, MemorySource, MemoryState } from "./types.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** Internal row shape — what SQLite returns */
export type SqlRow = {
  id: string;
  workspace_hash: string;
  session_id: string;
  category: string;
  topic: string;
  content: string;
  confidence: number;
  source: string;
  last_validated_at: number;
  created_at: number;
  supersedes: string | null;
  tags: string;
  session_id_ref: string;
  state: string;
  deleted_at: number | null;
  valid_from?: number | null;
  outside_content?: number | null;
};

/**
 * Build an FTS5 MATCH expression from a free-text search term.
 * Tokenizes to word characters and ORs quoted tokens so user input can never
 * produce FTS5 syntax errors (quotes, '-', '*', ':' are all stripped).
 * Camel-case components are also queried together: `SampleApp` can match the
 * FTS tokens produced by `Sample-app` without turning every component into a
 * broad standalone OR term.
 * Returns undefined when no usable tokens remain (caller falls back to LIKE).
 *
 * The 24-token cap (up from 12) keeps multi-part retrieval queries — the
 * injector appends recent user turns, newest-first — useful: with 12 tokens
 * the previous-turn context was almost always cut off entirely for a typical
 * current message length.
 */
export function buildFtsMatchQuery(term: string | undefined): string | undefined {
  if (!term) return undefined;
  const tokens = term.match(/[\p{L}\p{N}_]{2,}/gu)?.slice(0, 24);
  if (!tokens || tokens.length === 0) return undefined;
  // Prefix queries ("auth"* matches "authentication") preserve the substring
  // recall the old LIKE scan had, while BM25 still ranks by relevance.
  const expressions = tokens.map((token) => {
    const camelParts =
      token
        .replace(/([a-z\d])([A-Z])/g, "$1 $2")
        .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
        .match(/[\p{L}\p{N}_]{2,}/gu) ?? [];
    const raw = `"${token}"*`;
    if (camelParts.length < 2) return raw;
    const components = camelParts.map((part) => `"${part}"*`).join(" AND ");
    return `(${raw} OR (${components}))`;
  });
  return expressions.join(" OR ");
}

/** Canonical column definition for the memories table. */
export const MEMORIES_TABLE_BODY = `(
  id TEXT PRIMARY KEY,
  workspace_hash TEXT NOT NULL,
  session_id TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('project-structure', 'decision', 'convention', 'fact', 'context', 'preference')),
  topic TEXT NOT NULL,
  content TEXT NOT NULL,
  confidence REAL NOT NULL CHECK(confidence >= 0.0 AND confidence <= 1.0),
  source TEXT NOT NULL CHECK(source IN ('user', 'agent-tool', 'agent-observation', 'manual')),
  last_validated_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  supersedes TEXT,
  tags TEXT DEFAULT '[]',
  session_id_ref TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'live' CHECK(state IN ('live', 'superseded', 'deleted')),
  deleted_at INTEGER,
  valid_from INTEGER,
  outside_content INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY(supersedes) REFERENCES memories(id)
)`;

/**
 * Columns a database created by an earlier build lacks. Each is nullable or
 * defaulted, so that build still reads and writes the file once they exist.
 */
export const ADDED_MEMORY_COLUMNS: ReadonlyArray<readonly [name: string, definition: string]> = [
  ["valid_from", "INTEGER"],
  ["outside_content", "INTEGER NOT NULL DEFAULT 0"]
];

/** One vector per memory: little-endian Float32 bytes (`encodeVector`), `dimensions` floats long. */
export const MEMORY_EMBEDDINGS_TABLE_BODY = `(
  memory_id TEXT PRIMARY KEY,
  model TEXT NOT NULL,
  dimensions INTEGER NOT NULL,
  vector BLOB NOT NULL
)`;

export const MEMORY_EMBEDDINGS_MODEL_INDEX =
  "CREATE INDEX IF NOT EXISTS idx_memory_embeddings_model ON memory_embeddings(model)";

export function rowToRecord(row: SqlRow): MemoryRecord {
  return {
    id: row.id,
    workspaceHash: row.workspace_hash,
    sessionId: row.session_id,
    category: row.category as MemoryCategory,
    topic: row.topic,
    content: row.content,
    confidence: row.confidence,
    source: row.source as MemorySource,
    lastValidatedAt: row.last_validated_at,
    createdAt: row.created_at,
    supersedes: row.supersedes ?? undefined,
    // Coerce, never throw: one malformed row must not blank the GUI memory
    // list (Swift decodes [MemoryRecord] all-or-nothing). A tag like a bare
    // number ("2026") historically poisoned the whole workspace's list while
    // the category chips (plain COUNT) kept rendering.
    tags: normalizeMemoryTags(safeParseTags(row.tags)),
    sessionIdRef: row.session_id_ref,
    state: (row.state as MemoryState | undefined) ?? "live",
    deletedAt: row.deleted_at ?? undefined,
    ...(typeof row.valid_from === "number" ? { validFrom: row.valid_from } : {}),
    ...(row.outside_content === 1 ? { fromOutsideContent: true } : {})
  };
}

/** Parse the tags JSON column; unparseable values degrade to []. */
function safeParseTags(raw: string | null | undefined): unknown {
  if (raw === null || raw === undefined) return [];
  try {
    return JSON.parse(raw);
  } catch (error) {
    noteSuppressedError("memory-store-schema.safeParseTags", error, "probe");
    return [];
  }
}

/**
 * Tags are `[string]` by contract, but they flow in from model-authored tool
 * args. Coerce scalars to their string form, drop the rest —
 * at this single row↔record plane so every read AND write path (create,
 * update) inherits the guarantee and poisoned rows self-heal.
 */
export function normalizeMemoryTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const tag of value) {
    if (typeof tag === "string") {
      const trimmed = tag.trim();
      if (trimmed.length > 0) out.push(trimmed);
    } else if (typeof tag === "number" || typeof tag === "boolean") {
      out.push(String(tag));
    }
    // Objects/arrays/null carry no meaningful tag — dropped.
  }
  return out;
}

export function generateMemoryId(): string {
  return `mem_${Date.now().toString(36)}_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
}
