import type { FolderIndexProgressSink } from "./project-knowledge-progress.js";
import type { KnowledgeSearchLevel } from "./project-knowledge-search.js";
import type {
  ProjectKnowledgeRerankerConfig,
  ProjectKnowledgeRetrievalConfig,
  ProjectKnowledgeSearchResult,
  ProjectKnowledgeSource,
  ProjectKnowledgeSourceBreakdown,
  ProjectKnowledgeStatus,
  ProjectKnowledgeStorage,
  ProjectKnowledgeSyncControl,
  ProjectKnowledgeSyncOptions
} from "./project-knowledge-types.js";

export interface KnowledgeSearchOptions {
  /** `files` searches file cards (which file is about X?), `chunks` (default) passages. */
  level?: KnowledgeSearchLevel;
  /** Absolute folder/file prefixes the hits must lie in. */
  pathPrefixes?: readonly string[];
  /**
   * A search over the user's working folders: adds the file-name feedback lane
   * (`searchNameFeedback`) and reranks with the bundled model when enabled.
   */
  folderScoped?: boolean;
  /**
   * At most one hit per file (its best passage), so a page lists that many
   * files — collapsed within the lanes' pools (4× the page per lane), so a
   * file whose passages fill a whole pool can still crowd others out.
   */
  distinctFiles?: boolean;
  /**
   * `false`: the fused lane order, never reranked — for a caller that cannot
   * wait on the model (the pre-turn folder block; a warm 10-candidate rerank
   * measured 2.3–3.2 s on an M4 Pro, 2026-10-07, against ~0.1 s for the lanes).
   */
  rerank?: false;
  /**
   * The reranker for this search instead of the index's configured one (a
   * shared index serves callers whose switches differ): `null` names none, the
   * folder-search default still applies.
   */
  reranker?: ProjectKnowledgeRerankerConfig | null;
}

export type KnowledgeSyncOptions = ProjectKnowledgeSyncOptions & {
  progress?: FolderIndexProgressSink;
  control?: ProjectKnowledgeSyncControl;
  waitForVectors?: boolean;
  /**
   * Stops the pass between files and the readers of the file in hand. Passed
   * explicitly so a pass that runs on another thread can be told to cancel; a
   * pass without one follows the ambient tool-call signal it was started under.
   */
  signal?: AbortSignal;
};

/**
 * One search as the index's store answers it — plain data, so it can cross a
 * thread boundary. The query is embedded and the head reranked by the caller.
 */
export interface KnowledgeCandidateQuery {
  /** Trimmed, non-empty. */
  query: string;
  /** Hits the caller will keep; sizes the lanes' pools. */
  limit: number;
  options: Pick<
    KnowledgeSearchOptions,
    "level" | "pathPrefixes" | "folderScoped" | "distinctFiles"
  >;
  /** Fused hits to return: the head a reranker rescores, or `limit` when none will. */
  head: number;
  /** The embedded query; `null` skips the vector lane. */
  queryVector: Float32Array | null;
}

/**
 * The project knowledge index as every consumer sees it: each call that may
 * touch the store is a promise, so the store can live on another thread.
 * Consumers hold this, never the class; `openKnowledgeIndex` is the one way to
 * get one.
 */
export interface KnowledgeIndex {
  /** Resolves once the storage is in the current schema (immediately unless a migration runs). */
  whenReady(): Promise<void>;
  /** Synchronous: retrieval settings are mirrored by the caller's side, the next request sees them. */
  configure(config: ProjectKnowledgeRetrievalConfig): void;
  /** Semantic retrieval is on: chunks get vectors. */
  isEmbeddingsEnabled(): boolean;
  close(): Promise<void>;
  status(): Promise<ProjectKnowledgeStatus>;
  /** On-disk size (database, WAL, shared memory) and the chunks that already have a vector. */
  storage(): Promise<ProjectKnowledgeStorage>;
  /** Rows (files) at or under `folder`. */
  countFilesUnder(folder: string): Promise<number>;
  /** Indexing is paused by the user; outlives a restart. */
  isPaused(): Promise<boolean>;
  setPaused(paused: boolean): Promise<void>;
  /** Delete every file, chunk, vector and FTS row and give the space back; only the pause survives. */
  clear(): Promise<void>;
  /** The index split by source — which folder holds what, and what failed where. */
  sourceStatus(
    sources: readonly ProjectKnowledgeSource[]
  ): Promise<ProjectKnowledgeSourceBreakdown>;
  /** Full pass over `sources`; each file is searchable once committed. */
  sync(
    sources: ProjectKnowledgeSource[],
    options?: KnowledgeSyncOptions
  ): Promise<ProjectKnowledgeStatus>;
  /** Re-index exactly these paths (a watcher's changes); paths outside `sources` are ignored. */
  syncPaths(
    paths: Iterable<string>,
    sources: ProjectKnowledgeSource[],
    options?: ProjectKnowledgeSyncOptions & { waitForVectors?: boolean }
  ): Promise<ProjectKnowledgeStatus>;
  /** Drop every file under none of `retainedRoots`. */
  pruneOutside(retainedRoots: readonly string[]): Promise<{ files: number; chunks: number }>;
  /** Resolves once the vector backfill has nothing left (tests, evals, shutdown). */
  vectorsDrained(): Promise<void>;
  search(
    query: string,
    limit?: number,
    options?: KnowledgeSearchOptions
  ): Promise<ProjectKnowledgeSearchResult[]>;
  /** Word-FTS lane alone, with the substring scan when it finds nothing (tests, diagnostics). */
  searchFts(query: string, limit: number): Promise<ProjectKnowledgeSearchResult[]>;
}

/** What the IPC index overview reads. */
export type KnowledgeIndexStatusReader = Pick<
  KnowledgeIndex,
  "status" | "storage" | "isEmbeddingsEnabled" | "isPaused" | "sourceStatus"
>;
