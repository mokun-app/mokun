/**
 * Memory artifacts — search and retrieval logic.
 *
 * Provides higher-level query operations that combine multiple store methods
 * to produce ranked, deduplicated results for context injection.
 */

import {
  DEFAULT_INJECTION_MIN_CONFIDENCE,
  type MemoryCategory,
  type MemoryFilters,
  type MemoryRecord,
  type MemorySearchQuery
} from "./types.js";
import { type MemoryStore } from "./memory-store.js";
import { countTokens } from "../utils/tokenizer.js";

/**
 * Baseline categories for context injection. `preference` belongs here: it is
 * otherwise only reachable via query hits, so a stable preference of the
 * workspace ("concise answers") would never be injected for a coding query.
 */
const DEFAULT_CONTEXT_CATEGORIES: MemoryCategory[] = [
  "project-structure",
  "decision",
  "convention",
  "fact",
  "context",
  "preference"
];

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

export interface SearchResult {
  /** Matching memories ranked by relevance */
  results: MemoryRecord[];
  /** Total count before pagination (if known) */
  totalCount: number;
  /** The search term used */
  searchTerm?: string;
}

export interface ContextMemoryResult {
  /** Memories selected for context injection */
  memories: MemoryRecord[];
  /** Estimated token budget consumed */
  estimatedTokens: number;
  /** Categories included */
  categoriesIncluded: MemoryCategory[];
}

// ---------------------------------------------------------------------------
// MemoryQuery — search and retrieval logic
// ---------------------------------------------------------------------------

export class MemoryQuery {
  private readonly store: MemoryStore;

  constructor(store: MemoryStore) {
    this.store = store;
  }

  /**
   * Search memories with lexical matching across topic and content.
   * Results are ranked by topic match priority, then confidence, then recency.
   */
  search(query: MemorySearchQuery): SearchResult {
    const results = this.store.search(query);
    return {
      results,
      totalCount: results.length,
      searchTerm: query.searchTerm
    };
  }

  /**
   * List memories with filters.
   * Supports filtering by workspace, category, topic, source, tags, and confidence.
   */
  list(filters: MemoryFilters): SearchResult {
    const results = this.store.list(filters);
    return {
      results,
      totalCount: results.length
    };
  }

  /**
   * Find memories by tags.
   * Returns all memories that have any of the specified tags.
   */
  findByTags(workspaceHash: string, tags: string[], maxResults?: number): SearchResult {
    const results = this.store.listByTags(workspaceHash, tags, maxResults);
    return {
      results,
      totalCount: results.length
    };
  }

  /**
   * Get memories suitable for context injection.
   * Selects high-confidence recent memories from relevant categories,
   * respecting a token budget. `preference` is included by default so a
   * stable preference of the workspace reaches its sessions even when the
   * query does not happen to match it lexically or semantically.
   */
  getMemoriesForContext(
    workspaceHash: string,
    options?: {
      maxTokens?: number; // default 2000
      categories?: MemoryCategory[];
      minConfidence?: number; // default DEFAULT_INJECTION_MIN_CONFIDENCE
      maxResults?: number; // default 10
    }
  ): ContextMemoryResult {
    const maxTokens = options?.maxTokens ?? 2000;
    const minConfidence = options?.minConfidence ?? DEFAULT_INJECTION_MIN_CONFIDENCE;
    const categories = options?.categories ?? DEFAULT_CONTEXT_CATEGORIES;

    // Fetch memories matching the criteria
    const allMemories = this.store.list({
      workspaceHash,
      category: categories,
      minConfidence,
      maxResults: options?.maxResults ?? 10
    });

    // Sort by confidence desc, then recency
    const sorted = [...allMemories].sort((a, b) => {
      if (b.confidence !== a.confidence) return b.confidence - a.confidence;
      return b.createdAt - a.createdAt;
    });

    // Select memories within the real tokenizer budget.
    const selected: MemoryRecord[] = [];
    let totalTokens = 0;

    for (const memory of sorted) {
      const estimatedTokens = Math.max(16, countTokens(memory.content));
      if (totalTokens + estimatedTokens > maxTokens && selected.length > 0) {
        break;
      }
      selected.push(memory);
      totalTokens += estimatedTokens;
    }

    const categoriesIncluded = [...new Set(selected.map((m) => m.category))] as MemoryCategory[];

    return {
      memories: selected,
      estimatedTokens: totalTokens,
      categoriesIncluded
    };
  }

  /**
   * Find potential duplicates for a given topic.
   * Used during memory creation to avoid redundant entries.
   */
  findDuplicates(workspaceHash: string, topic: string, excludeId?: string): MemoryRecord[] {
    return this.store.findPotentialDuplicates(workspaceHash, topic, excludeId);
  }

  /**
   * Get stale memories that may need review or expiration.
   */
  getStaleMemories(maxAgeDays: number, minConfidence: number) {
    return this.store.getStaleMemories(maxAgeDays, minConfidence);
  }

  /**
   * Get statistics about the memory store for a workspace.
   */
  getStatistics(workspaceHash: string) {
    const byCategory = this.store.countByCategory(workspaceHash);
    const total = this.store.totalCount(workspaceHash);

    return {
      total,
      byCategory
    };
  }
}
