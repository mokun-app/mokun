/**
 * Memory artifacts system — type definitions.
 *
 * Implements the persistent, compact knowledge storage described in:
 * - docs/plan/02-system-architecture.md (Storage architecture)
 * - docs/plan/09-gap-closure-and-operational-hardening.md (Memory governance)
 */

// ---------------------------------------------------------------------------
// Memory categories — what kind of knowledge this record holds
// ---------------------------------------------------------------------------

export type MemoryCategory =
  | "project-structure" // File locations, module layout, directory conventions
  | "decision" // Architectural decisions, trade-offs made
  | "convention" // Coding standards, naming patterns agreed upon
  | "fact" // Concrete facts about the project (APIs used, deps)
  | "context" // Background context useful for future sessions
  | "preference"; // Stable preference of the user within this workspace — scoped like every other memory

// ---------------------------------------------------------------------------
// Memory sources — how this record was created
// ---------------------------------------------------------------------------

export type MemorySource =
  | "user" // Explicitly provided by user
  | "agent-tool" // Extracted by agent via tool call
  | "agent-observation" // Inferred from code analysis
  | "manual"; // Written directly to memory file

// ---------------------------------------------------------------------------
// Memory record — the core data model
// ---------------------------------------------------------------------------

/**
 * Explicit lifecycle state — the single authoritative liveness signal.
 * Confidence stays a pure quality signal — it never doubles as liveness. Only `live` rows are returned
 * by retrieval paths (via the `live_memories` SQL view).
 */
export type MemoryState = "live" | "superseded" | "deleted";

export interface MemoryRecord {
  /** UUID v7 for time-sortable IDs */
  id: string;
  /** Hash of workspace path — namespaces memories per project */
  workspaceHash: string;
  /** Session that originated this memory */
  sessionId: string;
  /** Category classification */
  category: MemoryCategory;
  /** Short descriptive label (e.g., "auth-module-location") */
  topic: string;
  /** The actual memory content (markdown-friendly) */
  content: string;
  /** Reliability score, 0.0 to 1.0 */
  confidence: number;
  /** Provenance of this record */
  source: MemorySource;
  /** Timestamp of last validation */
  lastValidatedAt: number;
  /** Creation timestamp */
  createdAt: number;
  /** ID of record this supersedes (for updates/edits) */
  supersedes: string | undefined;
  /** Searchable tags */
  tags: string[];
  /** Reference session for provenance lookups */
  sessionIdRef: string;
  /** Lifecycle state — the authoritative liveness signal (defaults to "live") */
  state: MemoryState;
  /** Timestamp the record left the "live" state, if any; on a replaced record, the day it stopped holding */
  deletedAt: number | undefined;
  /** Day the fact began to hold, when its writer named one; otherwise it holds from `createdAt` */
  validFrom?: number | undefined;
  /** Its text repeats content the writing run took in from outside (a web page, a connector result, a foreign file) */
  fromOutsideContent?: boolean | undefined;
}

// ---------------------------------------------------------------------------
// Input types — what callers provide when creating/updating memories
// ---------------------------------------------------------------------------

export interface CreateMemoryInput {
  workspaceHash: string;
  sessionId: string;
  category: MemoryCategory;
  topic: string;
  content: string;
  confidence?: number | undefined; // defaults to 0.7 for agent, 1.0 for user
  source?: MemorySource; // defaults to "agent-tool"
  tags?: string[];
  supersedes?: string | undefined; // ID of record this replaces (for updates)
  /**
   * Origin timestamp (ms). Consolidation inherits the newest cluster member
   * so a rewrite does not look "recorded today". Defaults to now; never in the future.
   */
  createdAt?: number;
  /** Day the fact began to hold (ms), when the writer names one; never in the future. */
  validFrom?: number | undefined;
  /** The text repeats content the writing run took in from outside. */
  fromOutsideContent?: boolean | undefined;
}

export interface UpdateMemoryInput {
  /** ID of the record to update */
  id: string;
  /** New topic (optional) */
  topic?: string;
  /** New content (optional) */
  content?: string;
  /** New confidence (optional) */
  confidence?: number;
  /** New tags (optional, replaces existing) */
  tags?: string[];
}

// ---------------------------------------------------------------------------
// Query / filter types
// ---------------------------------------------------------------------------

/** Confidence floor for an explicit recall, search or list when the caller names none. */
export const DEFAULT_RECALL_MIN_CONFIDENCE = 0.3;

/** Confidence floor for memories injected into a prompt unasked; stricter than recall. */
export const DEFAULT_INJECTION_MIN_CONFIDENCE = 0.4;

export interface MemoryFilters {
  workspaceHash?: string;
  category?: MemoryCategory | MemoryCategory[];
  topic?: string;
  tags?: string[]; // match any of these tags
  source?: MemorySource | MemorySource[];
  minConfidence?: number;
  maxResults?: number; // default 50
  /** Read what held at this moment (ms) instead of what is live now: replaced records included. */
  asOf?: number | undefined;
}

export interface MemorySearchQuery {
  workspaceHash: string;
  searchTerm: string;
  category?: MemoryCategory;
  minConfidence?: number;
  maxResults?: number;
  /** Search what held at this moment (ms) instead of what is live now: replaced records included. */
  asOf?: number | undefined;
}

// ---------------------------------------------------------------------------
// Compaction types
// ---------------------------------------------------------------------------

export interface CompactionResult {
  /** Number of original records merged */
  mergedCount: number;
  /** ID of the new compacted record (if one was created) */
  compactedRecordId?: string;
  /** Categories that were processed */
  categoriesProcessed: MemoryCategory[];
}

export interface CompactionOptions {
  /** Minimum records in a category to trigger compaction */
  minRecordsPerCategory?: number;
  /** Maximum token budget for compacted output per category */
  maxTokensPerCategory?: number; // default 2000
}

// ---------------------------------------------------------------------------
// Context injection types
// ---------------------------------------------------------------------------

export interface MemoryContextInjection {
  /** Memories selected for injection into the current context */
  memories: MemoryRecord[];
  /** Total estimated token count of injected content */
  totalTokenEstimate: number;
  /** System message fragment to prepend */
  systemPromptFragment: string;
}

// ---------------------------------------------------------------------------
// Quality pipeline types
// ---------------------------------------------------------------------------

export interface ContradictionAlert {
  /** The new record being evaluated */
  newRecord: MemoryRecord;
  /** Existing records that appear contradictory */
  conflictingRecords: MemoryRecord[];
  /** Suggested action: "review", "overwrite", or "keep-both" */
  suggestedAction: "review" | "overwrite" | "keep-both";
}

export interface StaleMemory {
  id: string;
  topic: string;
  lastValidatedAt: number;
  ageDays: number;
  confidence: number;
}

// ---------------------------------------------------------------------------
// Observability — lightweight in-process counters so memory drift is visible
// ---------------------------------------------------------------------------

export interface MemoryObservability {
  /** Records written (excludes compaction summaries). */
  writes: number;
  /** Existing records auto-retired by recency-wins supersession on write. */
  superseded: number;
  /** Writes where a near-duplicate topic already existed. */
  duplicatesFlagged: number;
  /** Writes that conflicted with an existing memory (same topic, diverging content). */
  contradictionsFlagged: number;
  /** Stale, low-confidence memories demoted by the maintenance pass. */
  staleDemoted: number;
  /** Original records retired into compaction summaries. */
  compactedMerges: number;
  /** Context-injection retrievals performed (per user submit). */
  retrievals: number;
  /** Retrievals that returned no memories (a drift / coverage signal). */
  zeroResultRetrievals: number;
}

// ---------------------------------------------------------------------------
// Maintenance ("manage" stage) — scheduled background hygiene
// ---------------------------------------------------------------------------

export interface MaintenanceResult {
  /** Records merged into compaction summaries. */
  compactedMerges: number;
  /** Stale, low-confidence memories demoted (tombstoned). */
  staleDemoted: number;
  /** Old tombstones purged from the store. */
  tombstonesPurged: number;
  /** SQLite freelist reclaim (`skipped` | `incremental` | `full`). */
  vacuumMode: "skipped" | "incremental" | "full";
  /** Freelist pages removed by vacuum (0 when skipped). */
  freelistPagesReclaimed: number;
}
