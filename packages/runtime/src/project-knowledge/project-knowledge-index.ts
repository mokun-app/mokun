/**
 * Project knowledge index.
 *
 * A local-first retrieval layer for chat projects. It indexes project documents
 * and read-only context paths into a SQLite FTS table so the agent can retrieve
 * precise snippets instead of stuffing hundreds of files into the prompt.
 */

import { existsSync, lstatSync, mkdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import type { EmbeddingProvider } from "../embeddings/embedding-provider.js";
import { getLocalEmbeddingProvider } from "../embeddings/local-embedding-provider.js";
import { configureDocumentArtifactDiskCache } from "../tools/document/artifact-cache.js";
import { resetMediaTranscriptionCache } from "../tools/document/media-transcription.js";
import { runWithToolCallSignal } from "../tools/tool-call-context.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { mokunConfigDir } from "../tools/document/config-dir.js";
import { openGuardedSqlite } from "../utils/sqlite-file.js";
import { KnowledgeBudgetMonitor } from "./project-knowledge-budget.js";
import { searchKnowledgeCandidates, searchKnowledgeFts } from "./project-knowledge-candidates.js";
import { ChangeKeyedCache, KnowledgeChangeSignal } from "./project-knowledge-change-signal.js";
import { KnowledgeCheckpointWorker } from "./project-knowledge-checkpoint-host.js";
import { KnowledgeEmbedBackfill } from "./project-knowledge-embed-backfill.js";
import { readKnowledgeFamilies } from "./project-knowledge-families.js";
import {
  DEFAULT_MAX_FILE_BYTES,
  escapeLike,
  resolveCandidateForPath
} from "./project-knowledge-helpers.js";
import type {
  KnowledgeCandidateQuery,
  KnowledgeIndex,
  KnowledgeSearchOptions,
  KnowledgeSyncOptions
} from "./project-knowledge-index-types.js";
import { discardKnowledgeIndex } from "./project-knowledge-migration.js";
import {
  startKnowledgeMigration,
  type RunningMigration
} from "./project-knowledge-migration-host.js";
import { searchKnowledge } from "./project-knowledge-query.js";
import {
  KNOWLEDGE_SCHEMA_VERSION,
  initializeProjectKnowledgeSchema,
  readKnowledgePaused,
  type KnowledgeSchemaState,
  writeKnowledgePaused
} from "./project-knowledge-schema.js";
import {
  readKnowledgeCounts,
  summarizeKnowledgeSources
} from "./project-knowledge-source-status.js";
import { reclaimFreePages } from "./project-knowledge-storage.js";
import { ProjectKnowledgeSyncEngine } from "./project-knowledge-sync.js";
import { runKnowledgeSyncPass, settleKnowledgeVectors } from "./project-knowledge-sync-pass.js";
import type {
  ProjectKnowledgeIndexOptions,
  ProjectKnowledgeRerankerConfig,
  ProjectKnowledgeRetrievalConfig,
  ProjectKnowledgeSearchResult,
  ProjectKnowledgeSource,
  ProjectKnowledgeSourceBreakdown,
  ProjectKnowledgeStatus,
  ProjectKnowledgeStorage,
  ProjectKnowledgeSyncOptions
} from "./project-knowledge-types.js";
import { KnowledgeVectorCache } from "./project-knowledge-vector-cache.js";
import { openHarnessOwnedDirSync } from "../tools/workspace-write/harness-fs.js";

/**
 * How long `clear()` waits for a migration worker that was just stopped to let go of the file.
 * @provenance cap
 */
const CLEAR_BUSY_TIMEOUT_MS = 10_000;

export type {
  ProjectKnowledgeIndexOptions,
  ProjectKnowledgeRerankerConfig,
  ProjectKnowledgeRetrievalConfig,
  ProjectKnowledgeSearchResult,
  ProjectKnowledgeSource,
  ProjectKnowledgeSourceBreakdown,
  ProjectKnowledgeSourceKind,
  ProjectKnowledgeSourceStatus,
  ProjectKnowledgeStatus,
  ProjectKnowledgeSyncOptions
} from "./project-knowledge-types.js";

/**
 * `<workspace>/.mokun/project-knowledge.db`; a refused `.mokun` (a link, or a
 * path outside the workspace) moves the index to a private per-workspace folder
 * in the OS temp dir so opening the workspace never fails and nothing is
 * written through the link.
 */
function openWorkspaceKnowledgeDbPath(workspaceRoot: string): string {
  try {
    return path.join(openHarnessOwnedDirSync(workspaceRoot, ".mokun"), "project-knowledge.db");
  } catch (error) {
    noteSuppressedError("knowledge-index.mokun-dir", error, "best-effort");
    // Mokun's config dir, not os.tmpdir(): a sandboxed command may write TMPDIR
    // and could otherwise tamper with the index the model retrieves from.
    const key = createHash("sha256").update(workspaceRoot).digest("hex").slice(0, 16);
    const dir = path.join(mokunConfigDir(), "knowledge-fallback", key);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    return path.join(dir, "project-knowledge.db");
  }
}

export class ProjectKnowledgeIndex implements KnowledgeIndex {
  private readonly workspaceRoot: string;
  private readonly db: DatabaseSync;
  private readonly dbPath: string;
  private readonly syncEngine: ProjectKnowledgeSyncEngine;
  private readonly backfill: KnowledgeEmbedBackfill;
  private readonly budget: KnowledgeBudgetMonitor;
  private embeddingsEnabled = false;
  private readonly embeddingProvider: EmbeddingProvider;
  private reranker?: ProjectKnowledgeRerankerConfig | undefined;
  private folderRerank = false;
  private readonly vectorCache: KnowledgeVectorCache;
  private readonly migration: RunningMigration | null;
  private readonly ready: Promise<void>;
  private readonly checkpoint: KnowledgeCheckpointWorker;
  private readonly changes: KnowledgeChangeSignal;
  private readonly statusCounts: ChangeKeyedCache<
    Pick<ProjectKnowledgeStatus, "fileCount" | "chunkCount" | "lastIndexedAt" | "lastError">
  >;
  private readonly embeddedCounts: ChangeKeyedCache<{ embedded: number; embeddable: number }>;
  private readonly sourceBreakdown: ChangeKeyedCache<ProjectKnowledgeSourceBreakdown>;

  constructor(options: ProjectKnowledgeIndexOptions) {
    this.workspaceRoot = path.resolve(options.workspaceRoot);
    this.embeddingProvider = options.embeddingProvider ?? getLocalEmbeddingProvider();
    if (options.documentCacheDir) {
      configureDocumentArtifactDiskCache({ dir: options.documentCacheDir });
    }
    this.configure({ embeddingsEnabled: options.embeddingsEnabled, reranker: options.reranker });
    if (options.dbPath) mkdirSync(path.dirname(options.dbPath), { recursive: true });
    this.dbPath = options.dbPath ?? openWorkspaceKnowledgeDbPath(this.workspaceRoot);
    // A damaged file is set aside and the index rebuilt by the next sync: its rows
    // are derived from the user's files, and chunks salvaged without their text
    // rows would never be re-read.
    let schema = "ready" as KnowledgeSchemaState;
    this.db = openGuardedSqlite(this.dbPath, {
      label: "knowledge",
      schemaVersion: KNOWLEDGE_SCHEMA_VERSION,
      salvage: false,
      setup: (db) => {
        schema = initializeProjectKnowledgeSchema(db);
      }
    });
    // An index written by an older schema converts off the event loop; status
    // reads keep working on the files and chunks tables meanwhile.
    this.migration =
      schema === "ready"
        ? null
        : startKnowledgeMigration({
            db: this.db,
            dbPath: this.dbPath,
            workspaceRoot: this.workspaceRoot,
            onProgress: options.onMigrationProgress
          });
    this.ready = this.migration?.done ?? Promise.resolve();
    this.ready.catch((error: unknown) =>
      noteSuppressedError("knowledge-index.migration", error, "best-effort")
    );
    this.vectorCache = new KnowledgeVectorCache(this.db);
    this.checkpoint = new KnowledgeCheckpointWorker(this.db, this.dbPath);
    // Not while a migration holds the file: its VACUUM waits on every other writer's checkpoint.
    this.ready
      .then(() => this.checkpoint.start())
      .catch((error: unknown) =>
        noteSuppressedError("knowledge-index.checkpoint", error, "best-effort")
      );
    this.changes = new KnowledgeChangeSignal(this.dbPath);
    this.statusCounts = new ChangeKeyedCache(this.changes);
    this.embeddedCounts = new ChangeKeyedCache(this.changes);
    this.sourceBreakdown = new ChangeKeyedCache(this.changes);
    this.budget = new KnowledgeBudgetMonitor(this.db, {
      budget: options.sizeBudget,
      readFamilies: (db) =>
        this.checkpoint.readFamilies()?.then((families) => (families ? { families } : null)) ??
        readKnowledgeFamilies(db)
    });
    this.syncEngine = new ProjectKnowledgeSyncEngine(this.db, this.workspaceRoot, this.budget);
    this.backfill = new KnowledgeEmbedBackfill(
      this.db,
      this.embeddingProvider,
      () => this.embeddingsEnabled,
      this.ready,
      this.budget
    );
  }

  /** Resolves once the storage is in the current schema (immediately unless a migration runs). */
  whenReady(): Promise<void> {
    return this.ready;
  }

  configure(config: ProjectKnowledgeRetrievalConfig): void {
    this.embeddingsEnabled = config.embeddingsEnabled ?? false;
    this.folderRerank = config.folderRerank ?? false;
    this.reranker = config.reranker;
  }

  close(): Promise<void> {
    this.migration?.cancel();
    this.backfill.stop();
    this.checkpoint.close();
    this.changes.close();
    this.db.close();
    return Promise.resolve();
  }

  status(): Promise<ProjectKnowledgeStatus> {
    return Promise.resolve(this.readStatus());
  }

  private readStatus(): ProjectKnowledgeStatus {
    const counts = this.statusCounts.get("", () => readKnowledgeCounts(this.db));
    const budget = this.budget.summary();
    return { ...counts, ...(budget ? { budget } : {}) };
  }

  /** On-disk size (database, WAL, shared memory) and the chunks that already have a vector. */
  storage(): Promise<ProjectKnowledgeStorage> {
    const size = (file: string): number => {
      try {
        return statSync(file).size;
      } catch (error) {
        noteSuppressedError("project-knowledge.storage", error, "probe");
        return 0;
      }
    };
    const counts = this.embeddedCounts.get(this.embeddingProvider.id, () => {
      const row = this.db
        .prepare(
          `SELECT (SELECT COUNT(*) FROM project_knowledge_embeddings WHERE model = ?) AS embedded,
                  (SELECT COUNT(*) FROM project_knowledge_chunks WHERE embeds = 1) AS embeddable`
        )
        .get(this.embeddingProvider.id) as { embedded: number; embeddable: number };
      return row;
    });
    return Promise.resolve({
      storageBytes: ["", "-wal", "-shm"].reduce((sum, ext) => sum + size(this.dbPath + ext), 0),
      embeddedChunkCount: counts.embedded,
      embeddableChunkCount: counts.embeddable
    });
  }

  /** Rows (files) at or under `folder`. */
  countFilesUnder(folder: string): Promise<number> {
    const root = path.resolve(folder);
    const row = this.db
      .prepare(
        "SELECT COUNT(*) AS count FROM project_knowledge_files WHERE path = ? OR path LIKE ? ESCAPE '\\'"
      )
      .get(root, `${escapeLike(root.endsWith(path.sep) ? root : root + path.sep)}%`) as {
      count: number;
    };
    return Promise.resolve(row.count);
  }

  /** Semantic retrieval is on: chunks get vectors. */
  isEmbeddingsEnabled(): boolean {
    return this.embeddingsEnabled;
  }

  /** Indexing is paused by the user. Kept in the index's own database, so it outlives a restart and goes with the index it governs. */
  isPaused(): Promise<boolean> {
    return Promise.resolve(readKnowledgePaused(this.db));
  }

  setPaused(paused: boolean): Promise<void> {
    writeKnowledgePaused(this.db, paused);
    return Promise.resolve();
  }

  /**
   * Delete every file, chunk, vector and FTS row, then give the space back: the
   * tables are dropped and created again in the current schema, so this also
   * ends a migration that was still running. Only the pause survives. Safe
   * beside a running backfill: its buffered rows are dropped, and a vector it
   * still writes for a deleted chunk finds no row to attach to (chunk ids are
   * never reused); a file a pass was reading when this ran is discarded instead
   * of re-inserted.
   */
  clear(): Promise<void> {
    const paused = readKnowledgePaused(this.db);
    this.syncEngine.invalidate();
    this.migration?.cancel();
    this.checkpoint.stop();
    this.db.exec(`PRAGMA busy_timeout = ${CLEAR_BUSY_TIMEOUT_MS}`);
    try {
      discardKnowledgeIndex(this.db);
      initializeProjectKnowledgeSchema(this.db);
      this.backfill.reset();
      this.vectorCache.clear();
      writeKnowledgePaused(this.db, paused);
      this.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    } finally {
      this.db.exec("PRAGMA busy_timeout = 0");
      this.checkpoint.start();
    }
    return Promise.resolve();
  }

  /** The index split by source — which folder holds what, and what failed where. */
  sourceStatus(
    sources: readonly ProjectKnowledgeSource[]
  ): Promise<ProjectKnowledgeSourceBreakdown> {
    const key = JSON.stringify(sources.map(({ path: root, label, kind }) => [root, label, kind]));
    return Promise.resolve(
      this.sourceBreakdown.get(key, () => summarizeKnowledgeSources(this.db, sources))
    );
  }

  /**
   * Full pass: read every candidate (each file is searchable once committed)
   * while the vector backfill drains concurrently. `waitForVectors: false`
   * returns once every file is readable; the backfill continues and finishes
   * the progress itself.
   */
  async sync(
    sources: ProjectKnowledgeSource[],
    options: KnowledgeSyncOptions = {}
  ): Promise<ProjectKnowledgeStatus> {
    await this.ready;
    resetMediaTranscriptionCache();
    const pass = () =>
      runKnowledgeSyncPass(
        {
          db: this.db,
          syncEngine: this.syncEngine,
          backfill: this.backfill,
          budget: this.budget,
          embeddingsEnabled: this.embeddingsEnabled
        },
        sources,
        options
      );
    await (options.signal ? runWithToolCallSignal(options.signal, pass) : pass());
    return this.readStatus();
  }

  /** Drop every file under none of `retainedRoots` — see `ProjectKnowledgeSyncEngine.pruneOutside`. */
  async pruneOutside(retainedRoots: readonly string[]): Promise<{ files: number; chunks: number }> {
    await this.ready;
    return this.syncEngine.pruneOutside(retainedRoots);
  }

  /** Resolves once the vector backfill has nothing left (tests, evals, shutdown). */
  vectorsDrained(): Promise<void> {
    return this.backfill.drained();
  }

  /**
   * Re-index exactly these paths — the incremental counterpart to `sync`.
   *
   * `sync` walks every source directory to rediscover what changed; that walk is
   * the cost, not the indexing, since unchanged files are already fingerprint-
   * skipped. A watcher knows the changed paths outright, so it re-indexes those
   * and nothing else. Paths outside the configured sources are ignored rather
   * than trusted: the watcher must not be able to widen what gets indexed.
   */
  async syncPaths(
    paths: Iterable<string>,
    sources: ProjectKnowledgeSource[],
    options: ProjectKnowledgeSyncOptions & { waitForVectors?: boolean } = {}
  ): Promise<ProjectKnowledgeStatus> {
    await this.ready;
    resetMediaTranscriptionCache();
    const maxFileBytes = options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;
    const removed: string[] = [];
    this.budget.useOverrides(options.sizeBudget);

    const closeProducer = this.backfill.openProducer();
    try {
      for (const candidatePath of paths) {
        const candidate = resolveCandidateForPath(candidatePath, sources);
        if (!candidate) continue;
        if (!existsSync(candidate.path)) {
          removed.push(candidate.path);
          continue;
        }
        // The walk lists plain files only; a link inside a source (to a file
        // anywhere) is not one. A source root itself is the user's own choice.
        const isRoot = sources.some((source) => path.resolve(source.path) === candidate.path);
        if (!isRoot && !lstatSync(candidate.path).isFile()) continue;
        const outcome = await this.syncEngine.indexCandidate(candidate, maxFileBytes);
        if (outcome.status === "indexed") this.backfill.notify();
      }
      if (removed.length > 0) this.syncEngine.deleteFilesByPath(removed);
    } finally {
      closeProducer();
    }
    reclaimFreePages(this.db);
    await this.budget.measure();
    await settleKnowledgeVectors(this.backfill, options.waitForVectors, () => undefined);
    return this.readStatus();
  }

  async searchCandidates(
    request: KnowledgeCandidateQuery
  ): Promise<ProjectKnowledgeSearchResult[]> {
    await this.ready;
    return searchKnowledgeCandidates(this.db, this.vectorCache, this.embeddingProvider.id, request);
  }

  async search(
    query: string,
    limit = 8,
    options: KnowledgeSearchOptions = {}
  ): Promise<ProjectKnowledgeSearchResult[]> {
    return searchKnowledge(
      (request) => this.searchCandidates(request),
      this.embeddingProvider,
      {
        embeddingsEnabled: this.embeddingsEnabled,
        reranker: this.reranker,
        folderRerank: this.folderRerank
      },
      query,
      limit,
      options
    );
  }

  /** Word-FTS lane alone, with the substring scan when it finds nothing (tests, diagnostics). */
  async searchFts(query: string, limit: number): Promise<ProjectKnowledgeSearchResult[]> {
    await this.ready;
    return searchKnowledgeFts(this.db, query, limit);
  }
}
