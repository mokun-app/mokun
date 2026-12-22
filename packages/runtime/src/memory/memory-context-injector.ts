/**
 * Memory context injection — connects the memory system to agent conversations.
 *
 * Queries relevant memories and injects them as system messages before each
 * agent turn, providing persistent project knowledge across sessions.
 */

import type { MemoryRecord } from "./types.js";
import { normalizeWorkspaceHashes } from "./workspace-scope.js";
import { scaleToolBudget } from "../tools/tool-call-context.js";
import { countTokens } from "../utils/tokenizer.js";
import { formatMemoryInjection, formatMemoryOriginTag } from "./memory-record-format.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import {
  emptyInjection,
  resolveMemoryInjectionConfig,
  type MemoryInjectionConfig,
  type MemoryInjectionResult,
  type MemoryPrepareOutcome,
  type MemoryProjectScope,
  type MemorySubmitPrepareInput,
  type ResolvedMemoryInjectionConfig
} from "./memory-injection-config.js";
import {
  collectContextMemories,
  collectMemoryIndex,
  searchInjectionMemories,
  semanticSubmitScores
} from "./memory-context-collect.js";
import { renderMemoryIndexDelta, type MemoryIndexEntry } from "./memory-index.js";

export type {
  MemoryInjectionConfig,
  MemoryInjectionResult,
  MemoryPrepareOutcome,
  MemoryProjectScope,
  MemorySubmitPrepareInput
} from "./memory-injection-config.js";
export { keepQueryRelevantMemories } from "./memory-context-collect.js";

/** Per-message cap for the previous-turn context inside the retrieval query. */
const RETRIEVAL_CONTEXT_MESSAGE_CHARS = 300; // @provenance cap

/**
 * Build the retrieval query for a submit: the CURRENT message first — FTS
 * match terms come from the first ~12 tokens, so the live request must
 * dominate — followed by recent user turns (newest first) so terse follow-ups
 * ("what about the other one?") still retrieve what the conversation is
 * about instead of matching nothing.
 */
export function buildMemoryRetrievalQuery(
  currentMessage: string,
  previousUserMessages: readonly string[]
): string {
  const context = [...previousUserMessages]
    .reverse()
    .map((message) => message.trim().slice(0, RETRIEVAL_CONTEXT_MESSAGE_CHARS))
    .filter((message) => message.length > 0);
  return [currentMessage.trim(), ...context].filter((part) => part.length > 0).join("\n");
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// MemoryContextInjector — injects memories into agent context
// ---------------------------------------------------------------------------

/** Retrieval scope shared by every conversation's injector of one process. */
interface SharedMemoryInjection {
  config: ResolvedMemoryInjectionConfig;
  members: Set<MemoryContextInjector>;
}

/**
 * One conversation's memory injection: the per-submit snapshot, query and
 * language are its own; the retrieval scope (workspaces, labels, limits) is
 * shared with every {@link forSession} sibling so a scope change reaches all.
 */
export class MemoryContextInjector {
  private readonly shared: SharedMemoryInjection;
  /**
   * Snapshot of the last built injection message.
   *
   * The injection message sits directly after the system prompt in every
   * request — if it changes mid-run (e.g. the agent just saved a memory via
   * extract_memory), the provider's KV/prefix cache is invalidated and the
   * ENTIRE conversation must be re-prefilled on the next turn. That made
   * multi-memory save sequences extremely slow on local hardware.
   *
   * The snapshot is held until refresh() is called (once per user submit by
   * the agent controller), so memories saved during a run become visible on
   * the next user turn instead of re-prefilling every agent turn in between.
   */
  private cachedInjection: MemoryInjectionResult | null = null;
  /** Current user request, used to make the next snapshot task-relevant. */
  private pendingQuery: string | undefined;
  /** When true, skip retrieval for this submit (trivial-turn fast path). */
  private submitGated = false;
  /** Semantic similarity scores (memoryId → cosine) computed at submit time. */
  private semanticScores: Map<string, number> | null = null;
  private preparedSubmitKey: string | null = null;
  private preparedSubmitVersion = 0;
  /** This conversation's project scope; wins over the shared one (`setProjectScope`). */
  private projectScope: MemoryProjectScope | null = null;
  /**
   * The index this conversation has in its history: the notice that carries
   * it whole (`anchor`) and what index and deltas together list by now.
   */
  private announcedIndex: {
    anchor: string;
    entries: ReadonlyMap<string, MemoryIndexEntry>;
  } | null = null;

  constructor(config: MemoryInjectionConfig | SharedMemoryInjection) {
    this.shared =
      "members" in config
        ? config
        : { config: resolveMemoryInjectionConfig(config), members: new Set() };
    this.shared.members.add(this);
  }

  private get config(): ResolvedMemoryInjectionConfig {
    const scope = this.projectScope;
    if (!scope) return this.shared.config;
    return {
      ...this.shared.config,
      workspaceHash: scope.workspaceHash,
      workspaceHashes: normalizeWorkspaceHashes(scope.workspaceHash, scope.workspaceHashes),
      workspaceLabels: { ...scope.workspaceLabels },
      enabled: scope.enabled
    };
  }

  /**
   * Scope THIS conversation to its project's memory (workspace, linked
   * workspaces, labels, on/off); shared scope changes no longer reach it. An
   * unchanged scope keeps the snapshot (KV: the injection message stays).
   */
  setProjectScope(scope: MemoryProjectScope): void {
    const current = this.projectScope;
    if (
      current &&
      current.workspaceHash === scope.workspaceHash &&
      current.enabled === scope.enabled &&
      JSON.stringify(current.workspaceHashes) === JSON.stringify(scope.workspaceHashes) &&
      JSON.stringify(current.workspaceLabels) === JSON.stringify(scope.workspaceLabels)
    ) {
      return;
    }
    this.projectScope = {
      workspaceHash: scope.workspaceHash,
      workspaceHashes: [...scope.workspaceHashes],
      workspaceLabels: { ...scope.workspaceLabels },
      enabled: scope.enabled
    };
    this.cachedInjection = null;
  }

  /** A conversation's own injector over this retrieval scope; {@link release} it with the session. */
  forSession(): MemoryContextInjector {
    return new MemoryContextInjector(this.shared);
  }

  /** Stop receiving scope updates (the conversation is gone). */
  release(): void {
    this.shared.members.delete(this);
  }

  private updateSharedConfig(patch: Partial<ResolvedMemoryInjectionConfig>): void {
    this.shared.config = { ...this.shared.config, ...patch };
    for (const member of this.shared.members) member.cachedInjection = null;
  }

  setWorkspaceHashes(workspaceHashes: string[]): void {
    this.updateSharedConfig({
      workspaceHashes: normalizeWorkspaceHashes(this.config.workspaceHash, workspaceHashes)
    });
  }

  /**
   * Switch injection on or off for every conversation of this process (the
   * Mokun Chat space opts in). Off injects nothing; conversations keep their
   * injector, so turning it back on needs no new session.
   */
  setEnabled(enabled: boolean): void {
    if (this.config.enabled === enabled) return;
    this.updateSharedConfig({ enabled });
  }

  isEnabled(): boolean {
    return this.config.enabled;
  }

  /** Update provenance labels for linked workspaces (hash → project name). */
  setWorkspaceLabels(workspaceLabels: Record<string, string>): void {
    this.updateSharedConfig({ workspaceLabels: { ...workspaceLabels } });
  }

  /**
   * Drop the cached injection snapshot so the next buildInjectionMessage()
   * re-queries the store. Called once per user submit — NOT per agent turn —
   * to keep the prompt prefix byte-stable within a run.
   *
   * When the user's message is passed as `query`, the snapshot becomes
   * task-aware: memories matching the request (via FTS/BM25 search) are
   * blended with the high-confidence baseline and ranked by relevance,
   * instead of always injecting the same top-N by confidence. Because this
   * runs exactly once per submit, relevance targeting costs zero extra
   * KV-cache invalidation.
   */
  refresh(query?: string): void {
    this.cachedInjection = null;
    this.semanticScores = null;
    this.preparedSubmitKey = null;
    const trimmed = query?.trim();
    // Sized for a multi-turn retrieval query (current message + recent user
    // context, see buildMemoryRetrievalQuery).
    this.pendingQuery = trimmed && trimmed.length > 0 ? trimmed.slice(0, 1_200) : undefined;
  }

  /** Skip memory retrieval for the current user submit (trivial or non-task messages). */
  setSubmitGated(gated: boolean): void {
    this.submitGated = gated;
    if (this.preparedSubmitKey !== null) return;
    if (gated) {
      this.cachedInjection = emptyInjection();
    } else {
      this.cachedInjection = null;
    }
  }

  isSubmitGated(): boolean {
    return this.submitGated;
  }

  hasPreparedSnapshot(): boolean {
    return this.preparedSubmitKey !== null;
  }

  getPreparedQuery(): string | undefined {
    return this.pendingQuery;
  }

  getPreparedSubmitKey(): string | null {
    return this.preparedSubmitKey;
  }

  /**
   * Atomic per-submit preparation: bind query and gated state once,
   * then run lexical/semantic retrieval at most once for this submit key.
   */
  async prepareSubmit(input: MemorySubmitPrepareInput = {}): Promise<MemoryPrepareOutcome> {
    const submitKey = input.submitKey ?? `v${++this.preparedSubmitVersion}`;
    const trimmed = input.query?.trim();
    const pendingQuery = trimmed && trimmed.length > 0 ? trimmed.slice(0, 1_200) : undefined;
    if (
      this.preparedSubmitKey === submitKey &&
      this.pendingQuery === pendingQuery &&
      (input.gated === undefined || this.submitGated === input.gated)
    ) {
      return "reused";
    }

    if (input.gated !== undefined) {
      this.submitGated = input.gated;
    }

    this.cachedInjection = null;
    this.semanticScores = null;
    this.pendingQuery = pendingQuery;
    this.preparedSubmitKey = submitKey;

    if (this.submitGated || !this.config.enabled) {
      this.cachedInjection = emptyInjection();
      return "gated";
    }

    const query = this.pendingQuery;
    if (query) this.semanticScores = await semanticSubmitScores(this.config, query);
    return "prepared";
  }

  private retrievalInputs() {
    return { pendingQuery: this.pendingQuery, semanticScores: this.semanticScores };
  }

  /** Search memories for a specific query. */
  search(query: string): MemoryInjectionResult {
    return searchInjectionMemories(this.config, query);
  }

  /** Convenience wrapper — prefer {@link prepareSubmit} when language is known. */
  async prepareForSubmit(query?: string): Promise<void> {
    await this.prepareSubmit(query !== undefined ? { query } : {});
  }

  /**
   * Build a memory injection system message for the agent.
   * Queries relevant memories and formats them as a structured system message.
   * `promptBudgetTokens` (the live prompt budget; unknown = the configured
   * default-window budget) scales the token budget of the one snapshot per submit.
   */
  buildInjectionMessage(promptBudgetTokens?: number): MemoryInjectionResult {
    if (this.cachedInjection) {
      return this.cachedInjection;
    }
    if (this.submitGated || !this.config.enabled) {
      this.cachedInjection = emptyInjection();
      return this.cachedInjection;
    }
    try {
      const maxTokens =
        promptBudgetTokens === undefined
          ? this.config.maxTokens
          : scaleToolBudget(this.config.maxTokens, promptBudgetTokens);
      const memories = collectContextMemories(this.config, this.retrievalInputs(), maxTokens);

      // Observability: a per-submit retrieval just completed.
      this.config.memoryService.noteRetrieval(memories.memories.length, this.pendingQuery);
      // Touch-on-use: injected memories are evidently still relevant — keep
      // them out of the staleness demotion. Runs once per submit (snapshot).
      this.config.memoryService.markUsed(memories.memories.map((m) => m.id));

      if (memories.memories.length === 0) {
        this.cachedInjection = emptyInjection();
        return this.cachedInjection;
      }

      const message = formatMemoryInjection(memories.memories, (workspaceHash) =>
        formatMemoryOriginTag(workspaceHash, this.config.workspaceHash, this.config.workspaceLabels)
      );
      const categoriesIncluded = [...new Set(memories.memories.map((m) => m.category))];
      const index = collectMemoryIndex(this.config, maxTokens);

      this.cachedInjection = {
        success: true,
        systemMessage: message,
        memoryCount: memories.memories.length,
        tokenEstimate: Math.max(16, countTokens(message)),
        categoriesIncluded,
        ...(index ? { index } : {})
      };
      return this.cachedInjection;
    } catch (error) {
      const msg = unknownErrorMessage(error, "Unknown memory error");
      return {
        success: false,
        memoryCount: 0,
        tokenEstimate: 0,
        categoriesIncluded: [],
        error: `Memory injection failed: ${msg}`
      };
    }
  }

  /**
   * The index notice this submit owes the conversation, or undefined when its
   * history is current. The whole index is written while history does not hold
   * one (`isInHistory`: the first submit, or after a compaction folded it
   * away); afterwards only what the store gained or lost since.
   */
  indexNotice(isInHistory: (notice: string) => boolean): string | undefined {
    const index = this.cachedInjection?.index;
    if (!index) return undefined;
    if (!this.announcedIndex || !isInHistory(this.announcedIndex.anchor)) {
      this.announcedIndex = { anchor: index.text, entries: index.entries };
      return index.text;
    }
    const delta = renderMemoryIndexDelta(this.announcedIndex.entries, index.entries);
    this.announcedIndex = { anchor: this.announcedIndex.anchor, entries: index.entries };
    return delta;
  }

  /**
   * Convention/decision memories for the code-surface preamble. It runs its own
   * retrieval over the prepared query with the configured budget: the preamble
   * is composed before the live prompt budget (which sizes the injection
   * snapshot) is known, so it cannot read that snapshot.
   */
  getConventionMemories(): MemoryRecord[] {
    if (this.submitGated || !this.config.enabled) return [];
    const { memories } = collectContextMemories(
      this.config,
      this.retrievalInputs(),
      this.config.maxTokens
    );
    return memories.filter(
      (m) =>
        m.category === "convention" ||
        m.category === "project-structure" ||
        m.category === "decision"
    );
  }
}
