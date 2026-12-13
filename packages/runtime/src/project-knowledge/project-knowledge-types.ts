import type { EmbeddingProvider } from "../embeddings/embedding-provider.js";

/**
 * `document` / `read-only` are prose sources (project docs, reference paths).
 * `code` is workspace source, chunked at symbol boundaries rather than
 * paragraphs — see `project-knowledge-chunking.ts`.
 */
export type ProjectKnowledgeSourceKind = "document" | "read-only" | "code";

export interface ProjectKnowledgeSource {
  path: string;
  label?: string | undefined;
  kind: ProjectKnowledgeSourceKind;
}

export type KnowledgeMigrationStep = "vectors" | "text" | "compact";

export interface KnowledgeMigrationProgress {
  step: KnowledgeMigrationStep;
  done: number;
  total: number;
}

export interface ProjectKnowledgeIndexOptions {
  workspaceRoot: string;
  dbPath?: string | undefined;
  /** Enable semantic (vector) retrieval. Defaults to off until turned on. */
  embeddingsEnabled?: boolean | undefined;
  /** Embedding provider (defaults to the bundled in-process model). */
  embeddingProvider?: EmbeddingProvider | undefined;
  reranker?: ProjectKnowledgeRerankerConfig | undefined;
  /** Size budgets of this index's families, over the defaults (`project-knowledge-budget.ts`). */
  sizeBudget?: KnowledgeBudgetOverrides | undefined;
  /**
   * Where extracted documents persist across restarts. The index applies it to
   * the extraction code it runs, so a pass on another thread sees it too.
   */
  documentCacheDir?: string | undefined;
  /** Progress of a storage migration of an index written by an older version. */
  onMigrationProgress?: ((progress: KnowledgeMigrationProgress) => void) | undefined;
}

/** The bundled on-device Qwen3-Reranker (`embeddings/local-reranker.ts`). */
export type ProjectKnowledgeRerankerConfig = { kind: "local" };

export interface ProjectKnowledgeRetrievalConfig {
  /** Enable semantic (vector) retrieval. */
  embeddingsEnabled?: boolean | undefined;
  reranker?: ProjectKnowledgeRerankerConfig | undefined;
  /**
   * Rerank folder-scoped searches with the bundled on-device reranker when no
   * reranker is configured. Measured cost: ~2–3 s per search at the
   * RERANK_MAX_CANDIDATES head (embeddings/reranker-policy.ts). Off switch:
   * the same kill-switch as embeddings.
   */
  folderRerank?: boolean | undefined;
}

export interface ProjectKnowledgeSyncOptions {
  maxFiles?: number;
  maxDepth?: number;
  maxFileBytes?: number;
  /** Size budgets over the index's own for this pass and the vector backfill it starts. */
  sizeBudget?: KnowledgeBudgetOverrides | undefined;
}

/** What a walk left out of a source set, besides files no rule admits. */
export interface KnowledgeWalkSkipped {
  /** Online-only cloud files: skipped so they are never downloaded. */
  cloudOnlyFiles: number;
  cloudOnlyBytes: number;
  /** More admissible files existed than the file cap allows. */
  limitReached: boolean;
}

/**
 * Runtime controls of one sync pass (pause/resume, query-driven priority). Read
 * between files and between embedding batches, so a control that lives on
 * another thread answers by message and the pass never reads it synchronously.
 */
export interface ProjectKnowledgeSyncControl {
  /**
   * Resolves when indexing may continue, with the absolute paths that should
   * jump the queue (touched by a query or a ref) at that moment.
   */
  waitIfPaused(): Promise<ReadonlySet<string>>;
}

export interface ProjectKnowledgeStatus {
  fileCount: number;
  chunkCount: number;
  lastIndexedAt: number | null;
  lastError: string | null;
  /** Size-budget state; absent until the index has measured itself. */
  budget?: KnowledgeBudgetVerdict;
}

/** Index families a size budget bounds. */
export type KnowledgeBudgetFamily = "embeddings" | "chunks" | "wordFts" | "trigram";
export type KnowledgeBudgetScope = KnowledgeBudgetFamily | "total";
export type KnowledgeBudgetLevel = "ok" | "warn" | "stop";

export interface KnowledgeBudgetLimit {
  warnBytes: number;
  stopBytes: number;
}

export type KnowledgeBudgetConfig = Record<KnowledgeBudgetScope, KnowledgeBudgetLimit>;
export type KnowledgeBudgetOverrides = {
  [scope in KnowledgeBudgetScope]?: Partial<KnowledgeBudgetLimit> | undefined;
};

export interface KnowledgeBudgetEntry extends KnowledgeBudgetLimit {
  scope: KnowledgeBudgetScope;
  /** Null while the family's bytes are unknown (no `dbstat` in this SQLite build). */
  bytes: number | null;
  level: KnowledgeBudgetLevel;
}

export interface KnowledgeBudgetVerdict {
  /** The worst level of any entry. */
  level: KnowledgeBudgetLevel;
  entries: KnowledgeBudgetEntry[];
  /** False once a lexical family or the total is at its stop. */
  admitNewFiles: boolean;
  /** True once the embeddings family or the total is at its stop. */
  pauseVectors: boolean;
  /** What the worst entry crossed, in words; null at `ok`. */
  reason: string | null;
}

export interface ProjectKnowledgeStorage {
  /** Database, WAL and shared-memory files on disk. */
  storageBytes: number;
  /** Chunks with a vector for the active embedding model. */
  embeddedChunkCount: number;
  /** Chunks that get a vector at all (source code does not); what `embeddedChunkCount` counts towards. */
  embeddableChunkCount: number;
}

/** A file the index could not read — named, never a bare message. */
export interface ProjectKnowledgeFileError {
  path: string;
  error: string;
}

/** Index rows attributed to one place (a source, or the rows no source owns). */
export interface ProjectKnowledgeFileStats {
  fileCount: number;
  chunkCount: number;
  lastIndexedAt: number | null;
  errorCount: number;
  /** Newest first, capped (`MAX_SOURCE_ERRORS`). */
  errors: ProjectKnowledgeFileError[];
}

export interface ProjectKnowledgeSourceStatus extends ProjectKnowledgeFileStats {
  path: string;
  label: string;
  kind: ProjectKnowledgeSourceKind;
}

export interface ProjectKnowledgeSourceBreakdown {
  sources: ProjectKnowledgeSourceStatus[];
  /**
   * Rows under no current source (a folder no live chat has open any more) —
   * still searchable, so the overview names them instead of hiding them.
   */
  other: ProjectKnowledgeFileStats | null;
}

/**
 * Prior deadline of a search the harness runs before or during a turn, until
 * that search has latency samples. Past it the turn goes on without hits.
 * Measured (M4 Pro, fused lanes, no rerank): 35–100 ms warm from 172 to
 * 25,749 chunks; 1.4–2.9 s for the first search of a process (embedding model
 * load).
 * @provenance prior
 */
export const PROJECT_SEARCH_DEADLINE_MS = 4_000;

/**
 * Most hits one index search returns (the fused head it reranks is a multiple of this).
 * @provenance cap
 */
export const MAX_KNOWLEDGE_SEARCH_RESULTS = 30;

export interface ProjectKnowledgeSearchResult {
  path: string;
  title: string;
  chunkIndex: number;
  score: number;
  text: string;
  /** Document address of the chunk (`Kosten!A4:F9`, `p=4`, `slide=7`). */
  ref?: string;
  /** `card` = a file card (level "files"). */
  kind?: "card";
}

/** Index families whose disk bytes `measureKnowledgeFootprint` reports (one per table plus its indexes). */
export type KnowledgeFootprintFamily =
  | "embeddings"
  | "chunks"
  | "wordFts"
  | "trigram"
  | "files"
  | "other";

export type KnowledgeFamilyBytes = Record<KnowledgeFootprintFamily, number>;

export interface KnowledgeTableBytes {
  name: string;
  family: KnowledgeFootprintFamily;
  bytes: number;
}

/** Families whose bytes are split across sources (files and other are not). */
export type KnowledgeAttributedFamily = "embeddings" | "chunks" | "wordFts" | "trigram";

export interface KnowledgeSourceFootprint {
  label: string;
  /** Absolute folder of a configured source; null for kind/label groups and the unowned row. */
  path: string | null;
  kind: ProjectKnowledgeSourceKind | null;
  fileCount: number;
  chunkCount: number;
  embeddedCount: number;
  /** Sum of `size_bytes` of the files read without error. */
  sourceBytes: number;
  /** UTF-8 bytes of chunk title + text. */
  textBytes: number;
  vectorBytes: number;
  /** Files whose chunk count reached `MAX_DOCUMENT_CHUNKS`. */
  filesAtChunkCap: number;
  /** Null when the `dbstat` probe is unavailable. */
  attributedBytes: Record<KnowledgeAttributedFamily, number> | null;
  attributedTotal: number | null;
  bytesPerMbText: number | null;
  bytesPerMbSource: number | null;
}

/** Rows that point at something that no longer exists (null: that table is absent). */
export interface KnowledgeOrphans {
  embeddingsWithoutChunk: number;
  chunksWithoutFile: number;
  chunksWithoutFts: number | null;
  ftsWithoutChunk: number | null;
  trigramWithoutChunk: number | null;
}

export interface KnowledgeFootprint {
  fileBytes: number;
  freeBytes: number;
  schemaVersion: number | null;
  /** Null when this SQLite build has no `dbstat`. */
  families: KnowledgeFamilyBytes | null;
  tables: KnowledgeTableBytes[] | null;
  sources: KnowledgeSourceFootprint[];
  orphans: KnowledgeOrphans;
}
