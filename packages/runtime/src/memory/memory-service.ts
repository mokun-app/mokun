/**
 * Memory artifacts — high-level service API.
 *
 * Provides the public interface for creating, reading, updating, and deleting
 * memory records. Orchestrates quality pipeline operations (deduplication,
 * contradiction detection, staleness checks).
 */

import {
  DEFAULT_RECALL_MIN_CONFIDENCE,
  type ContradictionAlert,
  type CreateMemoryInput,
  type MaintenanceResult,
  type MemoryFilters,
  type MemoryObservability,
  type MemoryRecord,
  type MemorySearchQuery,
  type StaleMemory,
  type UpdateMemoryInput
} from "./types.js";
import { redactSecretText } from "../replay/redaction.js";
import { MemoryStore } from "./memory-store.js";
import { MemoryQuery, type ContextMemoryResult, type SearchResult } from "./memory-query.js";
import { MemoryEmbeddingService } from "./memory-embedding-service.js";
import {
  createMemory,
  createMemoryWithSemanticDedup,
  detectContradictions,
  type CreateMemoryDedupResult,
  type CreateMemoryResult,
  type MemoryWriteDeps
} from "./memory-write-pipeline.js";
import {
  demoteStale,
  findStaleMemories,
  runMemoryMaintenance,
  type MemoryMaintenanceDeps
} from "./memory-maintenance.js";
import { logMemory, textRef } from "./memory-log.js";
import { LEGACY_UNSCOPED_WORKSPACE_HASH } from "./workspace-scope.js";
import type { EmbeddingProvider } from "../embeddings/embedding-provider.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

// ---------------------------------------------------------------------------
// Service options
// ---------------------------------------------------------------------------

export interface MemoryServiceOptions {
  /** Optional custom database path */
  dbPath?: string;
  /** Minimum confidence to include in search results (default {@link DEFAULT_RECALL_MIN_CONFIDENCE}) */
  defaultMinConfidence?: number;
  /** Age in days after which memories are considered stale (default 90) */
  staleAfterDays?: number;
  /** Override the embedding provider (tests/advanced). Defaults to the bundled local model. */
  embeddingProvider?: EmbeddingProvider;
}

// ---------------------------------------------------------------------------
// MemoryService — high-level API surface
// ---------------------------------------------------------------------------

/** A pasted key must not be stored and re-injected into later prompts. */
function redactMemoryInput(input: CreateMemoryInput): CreateMemoryInput {
  return {
    ...input,
    topic: redactSecretText(input.topic),
    content: redactSecretText(input.content)
  };
}

export class MemoryService {
  private readonly store: MemoryStore;
  private readonly query: MemoryQuery;
  private readonly defaultMinConfidence: number;
  private readonly staleAfterDays: number;
  /** Semantic retrieval via the bundled on-device embedding model (optional kill-switch). */
  readonly embeddings: MemoryEmbeddingService;
  private readonly obs: MemoryObservability = {
    writes: 0,
    superseded: 0,
    duplicatesFlagged: 0,
    contradictionsFlagged: 0,
    staleDemoted: 0,
    compactedMerges: 0,
    retrievals: 0,
    zeroResultRetrievals: 0
  };

  constructor(options: MemoryServiceOptions = {}) {
    const storeOptions: { dbPath?: string | undefined } = {};
    if (options.dbPath !== undefined) {
      storeOptions.dbPath = options.dbPath;
    }
    this.store = new MemoryStore(storeOptions);
    this.query = new MemoryQuery(this.store);
    this.embeddings = new MemoryEmbeddingService(this.store, options.embeddingProvider);
    this.defaultMinConfidence = options.defaultMinConfidence ?? DEFAULT_RECALL_MIN_CONFIDENCE;
    this.staleAfterDays = options.staleAfterDays ?? 90;
  }

  // ------------------------------------------------------------------
  // Accessors
  // ------------------------------------------------------------------

  /** The underlying query interface for advanced operations */
  get queryInterface(): MemoryQuery {
    return this.query;
  }

  /** The underlying store — for compaction and low-level access */
  getStore(): MemoryStore {
    return this.store;
  }

  /**
   * Return the legacy unscoped bucket's records to the workspace of the session
   * that wrote them. Whatever no session resolves for stays in the bucket,
   * readable only through an explicit memory link.
   */
  rescopeLegacyMemories(workspaceOfSession: (sessionId: string) => string | undefined): {
    moved: number;
    remaining: number;
  } {
    return this.store.rescopeBySession(LEGACY_UNSCOPED_WORKSPACE_HASH, workspaceOfSession);
  }

  // ------------------------------------------------------------------
  // CRUD Operations
  // ------------------------------------------------------------------

  /**
   * Create a new memory record with quality checks: duplicate and
   * contradiction detection, recency-wins supersession (`memory-write-pipeline.ts`).
   */
  create(rawInput: CreateMemoryInput): CreateMemoryResult {
    return createMemory(this.writeDeps(), redactMemoryInput(rawInput));
  }

  /**
   * Store a memory the user typed: it is added beside whatever the project
   * already holds on its topic. Which of two notes stays is the user's call in
   * the list, never a side effect of adding one.
   */
  createByHand(rawInput: CreateMemoryInput): MemoryRecord {
    return createMemory(this.writeDeps(), redactMemoryInput({ ...rawInput, source: "user" }), {
      retire: false
    }).record;
  }

  /** Create with semantic write-time dedup; falls back to `create` without embeddings. */
  createWithSemanticDedup(rawInput: CreateMemoryInput): Promise<CreateMemoryDedupResult> {
    return createMemoryWithSemanticDedup(this.writeDeps(), redactMemoryInput(rawInput));
  }

  private writeDeps(): MemoryWriteDeps {
    return { store: this.store, query: this.query, embeddings: this.embeddings, obs: this.obs };
  }

  private maintenanceDeps(): MemoryMaintenanceDeps {
    return { store: this.store, obs: this.obs, staleAfterDays: this.staleAfterDays };
  }

  /** Retrieve a single memory by ID */
  getById(id: string): MemoryRecord | undefined {
    return this.store.getById(id);
  }

  /** The records `id` replaced, newest replacement first: its earlier versions. */
  replacedBy(id: string, limit: number): MemoryRecord[] {
    return this.store.replacedBy(id, limit);
  }

  /** List memories matching filters */
  list(filters: MemoryFilters): SearchResult {
    // Apply default minimum confidence if not specified
    const effectiveFilters = {
      ...filters,
      minConfidence: filters.minConfidence ?? this.defaultMinConfidence
    };

    return this.query.list(effectiveFilters);
  }

  /** Search memories by keyword */
  search(searchQuery: MemorySearchQuery): SearchResult {
    // Apply default minimum confidence if not specified
    const effectiveQuery = {
      ...searchQuery,
      minConfidence: searchQuery.minConfidence ?? this.defaultMinConfidence
    };

    return this.query.search(effectiveQuery);
  }

  /** Update an existing memory record */
  update(input: UpdateMemoryInput): MemoryRecord | undefined {
    const updated = this.store.update({
      ...input,
      ...(input.content !== undefined ? { content: redactSecretText(input.content) } : {}),
      ...(input.topic !== undefined ? { topic: redactSecretText(input.topic) } : {})
    });
    // Topic/content changes invalidate the stored vector — re-embed so semantic
    // retrieval reflects the edit (fire-and-forget; never blocks the caller).
    if (updated && (input.topic !== undefined || input.content !== undefined)) {
      this.embeddings.scheduleEmbed([updated]);
    }
    return updated;
  }

  /** Soft-delete a memory record (creates tombstone) */
  softDelete(id: string, reason?: string): boolean {
    return this.store.softDelete(id, reason);
  }

  /** Hard-delete a memory record (permanent removal) */
  hardDelete(id: string): boolean {
    return this.store.hardDelete(id);
  }

  /** Permanently delete a project's memories in every state, tombstones included. */
  deleteWorkspaceMemories(workspaceHash: string): void {
    if (!workspaceHash.trim()) throw new Error("workspaceHash is required for project deletion");
    this.store.hardDeleteWorkspace(workspaceHash);
  }

  // ------------------------------------------------------------------
  // Retrieval Operations
  // ------------------------------------------------------------------

  /** Get memories suitable for context injection */
  getMemoriesForContext(
    workspaceHash: string,
    options?: Parameters<typeof this.query.getMemoriesForContext>[1]
  ): ContextMemoryResult {
    return this.query.getMemoriesForContext(workspaceHash, options);
  }

  /** Find memories by tags */
  findByTags(workspaceHash: string, tags: string[], maxResults?: number): SearchResult {
    return this.query.findByTags(workspaceHash, tags, maxResults);
  }

  // ------------------------------------------------------------------
  // Quality Pipeline Operations
  // ------------------------------------------------------------------

  /** Contradictions between a new record and existing same-topic records. */
  detectContradictions(
    newInput: CreateMemoryInput,
    existingRecords: MemoryRecord[]
  ): ContradictionAlert | undefined {
    return detectContradictions(newInput, existingRecords);
  }

  /** Stale memories that may need review or expiration (see `findStaleMemories`). */
  getStaleMemories(workspaceHash?: string): StaleMemory[] {
    return findStaleMemories(this.maintenanceDeps(), workspaceHash);
  }

  /**
   * Validate a memory record's staleness.
   * Updates the lastValidatedAt timestamp.
   */
  validateMemory(id: string): boolean {
    return this.store.touchValidation(id);
  }

  /** Tombstone stale, low-confidence memories so they stop polluting retrieval. */
  demoteStaleMemories(workspaceHash: string): number {
    return demoteStale(this.maintenanceDeps(), workspaceHash);
  }

  /** The scheduled consolidate / demote / purge / reclaim pass for a workspace. */
  runMaintenance(workspaceHash: string): Promise<MaintenanceResult> {
    return runMemoryMaintenance(this.maintenanceDeps(), workspaceHash);
  }

  /**
   * Touch-on-use: a memory that was actually surfaced (injected into context
   * or returned by recall) is evidently still relevant — refresh its
   * lastValidatedAt so the staleness demotion never retires proven memories.
   * Deliberately does NOT raise confidence: usage protects from decay;
   * strengthening requires re-confirmation (see createWithSemanticDedup).
   */
  markUsed(ids: string[]): void {
    try {
      this.store.touchValidations(ids);
    } catch (error) {
      // Never let bookkeeping break retrieval.
      noteSuppressedError("memory-service.markUsed", error);
    }
  }

  /**
   * Record the outcome of a context-injection retrieval. A zero-result
   * retrieval against a real query is a coverage/drift signal worth surfacing.
   */
  noteRetrieval(count: number, query?: string): void {
    this.obs.retrievals++;
    if (count === 0) {
      this.obs.zeroResultRetrievals++;
      if (query) logMemory("retrieval-empty", { query: textRef(query) });
    }
  }

  /** Snapshot of in-process observability counters. */
  getObservability(): MemoryObservability {
    return { ...this.obs };
  }

  // ------------------------------------------------------------------
  // Statistics & Maintenance
  // ------------------------------------------------------------------

  /** Get statistics about memories for a workspace */
  getStatistics(workspaceHash: string) {
    return this.query.getStatistics(workspaceHash);
  }

  /** Get total memory count across all workspaces */
  getTotalCount(): number {
    return this.store.totalCount();
  }

  /** Purge tombstone records (permanent cleanup) */
  purgeTombstones(): number {
    return this.store.purgeTombstones();
  }

  /** Close the database connection — call when shutting down */
  close(): void {
    this.store.close();
  }
}
