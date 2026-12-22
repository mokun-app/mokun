/**
 * Memory artifacts — compaction logic.
 *
 * Collapses NEAR-DUPLICATE memories: within a category, records that are
 * lexically near-identical are folded into the strongest one (highest
 * confidence, then newest); the weaker copies are retired as tombstones.
 *
 * Deliberately NOT a summarizer anymore. The old pass concatenated loosely
 * related records (≥0.2 word overlap!) into "<category>-summary" blobs with
 * a generic topic and LOWERED confidence — those blobs destroyed topical
 * FTS search, attracted unrelated semantic queries, and replaced precise
 * memories with mush. Write-time semantic dedup (createWithSemanticDedup)
 * now prevents most duplicates from ever landing; this pass only cleans up
 * what slipped through (e.g. saves made while the embedding model was cold).
 */

import type { CompactionOptions, MemoryCategory, MemoryRecord } from "./types.js";
import { type MemoryStore } from "./memory-store.js";
import { CooperativeSlice, STEPS_PER_CLOCK_READ } from "../utils/cooperative-slice.js";
import { lexicalWordSet, wordSetOverlap } from "../utils/text-segmentation.js";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export interface CompactionConfig extends CompactionOptions {
  /** Minimum lexical CONTENT overlap to treat two memories as the same fact (0-1). */
  similarityThreshold?: number;
}

const DEFAULT_CONFIG: CompactionConfig = {
  minRecordsPerCategory: 2,
  maxTokensPerCategory: 2000,
  similarityThreshold: 0.6
};

/** A record produced by a previous compaction pass (must not be re-compacted). */
function isCompactionSummary(memory: MemoryRecord): boolean {
  return memory.tags.includes("compacted") || memory.topic.endsWith("-summary");
}

// ---------------------------------------------------------------------------
// MemoryCompactor — compaction logic
// ---------------------------------------------------------------------------

export class MemoryCompactor {
  private readonly store: MemoryStore;
  private config: CompactionConfig;

  constructor(store: MemoryStore, config?: Partial<CompactionConfig>) {
    this.store = store;
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /** Update compaction configuration */
  configure(config: Partial<CompactionConfig>): void {
    this.config = { ...this.config, ...config };
  }

  /**
   * Run compaction for a specific workspace.
   * Groups memories by category and merges related entries.
   */
  async compactWorkspace(workspaceHash: string): Promise<{
    mergedCount: number;
    categoriesProcessed: MemoryCategory[];
  }> {
    const allMemoriesBefore = this.store.getAllForWorkspace(workspaceHash);
    const categoriesProcessed: MemoryCategory[] = [];
    let mergedCount = 0;

    // Group by category — but never feed prior compaction summaries back into
    // compaction, or repeated passes would build lossy summaries-of-summaries.
    const grouped = new Map<MemoryCategory, MemoryRecord[]>();

    for (const memory of allMemoriesBefore) {
      if (isCompactionSummary(memory)) continue;
      const existing = grouped.get(memory.category) ?? [];
      existing.push(memory);
      grouped.set(memory.category, existing);
    }

    // Process each category
    for (const [category, memories] of grouped) {
      const minRecords = this.config.minRecordsPerCategory ?? 3;
      if (memories.length < minRecords) {
        continue;
      }

      const result = await this.compactCategory(memories);
      mergedCount += result.merged;
      if (result.compactedRecordId !== undefined) {
        categoriesProcessed.push(category);
      }
    }

    return { mergedCount, categoriesProcessed };
  }

  /**
   * Collapse near-duplicate memories in one category: keep the strongest
   * record of each group untouched (topic, content, and confidence survive),
   * retire the near-copies into it.
   */
  private async compactCategory(
    memories: MemoryRecord[]
  ): Promise<{ compactedRecordId: string | undefined; merged: number }> {
    // Sort by confidence desc, then recency — group leaders come first.
    const sorted = [...memories].sort((a, b) => {
      if (b.confidence !== a.confidence) return b.confidence - a.confidence;
      return b.createdAt - a.createdAt;
    });

    // Group NEAR-DUPLICATES (strict content overlap; see areRelated).
    const slice = new CooperativeSlice();
    const groups = await this.groupRelated(sorted, slice);

    let compactedRecordId: string | undefined;
    let merged = 0;

    for (const group of groups) {
      if (group.length < 2) {
        continue; // Need at least 2 to collapse
      }

      // The leader is the strongest record (first by sort order above).
      const leader = group[0];
      if (!leader) {
        continue;
      }

      // Retire the near-copies into the leader: they drop out of retrieval
      // but stay as tombstones for the audit window. The leader keeps its
      // precise topic, content, and confidence.
      for (const duplicate of group.slice(1)) {
        if (this.store.markSuperseded(duplicate.id, leader.id, "collapsed near-duplicate")) {
          merged++;
        }
      }
      this.store.touchValidation(leader.id);

      compactedRecordId = leader.id;
      // A retirement is a handful of SQLite writes, far dearer than a pair test.
      if (slice.expired(STEPS_PER_CLOCK_READ)) await slice.yield();
    }

    return { compactedRecordId, merged };
  }

  /**
   * Group related memories by topic/content similarity. The pairwise test is
   * quadratic, so each record's word sets are built once up front and the
   * scan yields to the event loop between time slices.
   */
  private async groupRelated(
    memories: MemoryRecord[],
    slice: CooperativeSlice
  ): Promise<MemoryRecord[][]> {
    const threshold = this.config.similarityThreshold ?? 0.6;
    const profiles: RelatedProfile[] = [];
    for (const memory of memories) {
      profiles.push(toProfile(memory));
      if (slice.expired()) await slice.yield();
    }
    const groups: MemoryRecord[][] = [];
    const visited = new Uint8Array(memories.length);

    for (let leader = 0; leader < memories.length; leader++) {
      if (visited[leader]) {
        continue;
      }

      const group: MemoryRecord[] = [memories[leader]!];
      visited[leader] = 1;

      for (let other = 0; other < memories.length; other++) {
        if (visited[other]) {
          continue;
        }

        if (areRelated(profiles[leader]!, profiles[other]!, threshold)) {
          group.push(memories[other]!);
          visited[other] = 1;
        }
        if (slice.expired()) await slice.yield();
      }

      groups.push(group);
    }

    return groups;
  }
}

/** What {@link areRelated} compares, segmented once per record. */
interface RelatedProfile {
  category: MemoryCategory;
  /** A copy built from outside content is never collapsed with one that is not. */
  outside: boolean;
  content: ReadonlySet<string>;
  topic: ReadonlySet<string>;
}

function toProfile(memory: MemoryRecord): RelatedProfile {
  return {
    category: memory.category,
    outside: memory.fromOutsideContent === true,
    content: lexicalWordSet(memory.content),
    topic: lexicalWordSet(memory.topic)
  };
}

/** Whether two records state the same fact in near-identical words (the compactor's own test). */
export function sameFactText(a: MemoryRecord, b: MemoryRecord): boolean {
  return areRelated(toProfile(a), toProfile(b), DEFAULT_CONFIG.similarityThreshold ?? 0.6);
}

/**
 * Two memories are the SAME fact only when their contents overlap heavily,
 * or an almost-identical topic pairs with substantial content overlap.
 * (Looser thresholds merge loosely related memories into lossy blobs.)
 */
function areRelated(a: RelatedProfile, b: RelatedProfile, threshold: number): boolean {
  if (a.category !== b.category || a.outside !== b.outside) {
    return false;
  }
  const contentOverlap = wordSetOverlap(a.content, b.content);
  if (contentOverlap >= threshold) {
    return true;
  }
  const topicOverlap = wordSetOverlap(a.topic, b.topic);
  return topicOverlap >= 0.8 && contentOverlap >= 0.4;
}
