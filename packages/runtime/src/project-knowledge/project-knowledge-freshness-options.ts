/** The knowledge freshness service's timings and what its owner hands it. */

import type { KnowledgeIndex } from "./project-knowledge-index-types.js";
import type { FolderIndexProgress } from "./project-knowledge-progress-types.js";
import type { ProjectKnowledgeSource } from "./project-knowledge-types.js";

/**
 * Coalesce a burst of writes (a formatter, a branch switch) into one pass.
 * @provenance design
 */
export const DEFAULT_KNOWLEDGE_DEBOUNCE_MS = 750;
/**
 * Backstop for events the watcher never delivered.
 * @provenance design
 */
export const DEFAULT_KNOWLEDGE_RECONCILE_MS = 15 * 60 * 1000;
/**
 * Boot delay before the first full pass, so startup is not blocked by it.
 * @provenance design
 */
export const DEFAULT_KNOWLEDGE_INITIAL_SYNC_MS = 5_000;
/**
 * A burst larger than this is a branch switch or a dependency install, not
 * editing. Reconciling once beats re-indexing thousands of paths one by one.
 * @provenance design
 */
export const MAX_TARGETED_PATHS_PER_PASS = 200;

export interface ProjectKnowledgeFreshnessOptions {
  workspaceRoot: string;
  index: Pick<KnowledgeIndex, "sync" | "syncPaths"> &
    Partial<Pick<KnowledgeIndex, "pruneOutside" | "clear" | "isPaused" | "setPaused">>;
  /** Sources differ per surface (chat docs vs. workspace code) and can change. */
  getSources: () => ProjectKnowledgeSource[];
  /**
   * Directories to watch besides the workspace root (the chat's granted
   * folders). Re-read on `sourcesChanged()`.
   */
  getWatchRoots?: () => string[];
  /** Folder index progress for clients (runtime-owned scalar). */
  onProgress?: (progress: FolderIndexProgress) => void;
  /**
   * Every folder some chat or project still refers to, including the ones that
   * are not active right now. After a full reconcile the index drops the files
   * under none of them. `null` = not known, an empty list = implausible: both
   * mean never prune.
   */
  getRetainedRoots?: () => string[] | null;
  /** Files per reconcile pass (chat folders may hold thousands). */
  maxFiles?: number;
  debounceMs?: number;
  reconcileIntervalMs?: number;
  initialSyncDelayMs?: number;
  onError?: (error: unknown) => void;
  /** Test seam — defaults to the shared workspace change feed. */
  watch?: (
    root: string,
    onEvent: (event: { event: string; path: string }) => void
  ) => { stop: () => void };
}
