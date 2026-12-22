/**
 * Memory artifacts — recall_memories tool for agents.
 *
 * Allows the agent to query stored knowledge before starting tasks.
 */

import { type MemoryService } from "./memory-service.js";
import { DEFAULT_RECALL_MIN_CONFIDENCE, type MemoryCategory, type MemoryRecord } from "./types.js";
import {
  mergeMemoryRecords,
  normalizeWorkspaceHashes,
  rankMemoryRecords
} from "./workspace-scope.js";
import { countTokens } from "../utils/tokenizer.js";
import { failOpenBounds, withLearnedDeadline } from "../utils/deadline.js";
import { opClass } from "../utils/learned-deadline.js";
import { sortByRrf } from "../retrieval/hybrid-fusion.js";
import {
  MEMORY_DAY_MS,
  formatMemoryRecordedDay,
  parseMemoryDay,
  trimMemoryContentToSentence
} from "./memory-record-format.js";
import { sameFactText } from "./memory-compactor.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";

/**
 * Prior budget for the semantic half of hybrid recall. A cold or busy embedding
 * model must degrade the tool to its lexical result, never hang the agent
 * turn (the tool path tolerates slightly more latency than the per-submit
 * injector, hence the wider budget).
 * @provenance prior
 */
const HYBRID_RECALL_DEADLINE_MS = 2_500;

/** Earlier versions shown with a recalled memory; older ones are reachable through `asOf`. */
const MAX_EARLIER_VERSIONS = 2; // @provenance cap

/** How many of the best hits have their same-theme neighbours followed. */
const RELATED_FROM_TOP_HITS = 3; // @provenance design
/** Same-theme neighbours a recall adds beyond the hits themselves. */
const MAX_RELATED_RECALLED = 3; // @provenance cap

// ---------------------------------------------------------------------------
// Tool result shape
// ---------------------------------------------------------------------------

export interface RecallMemoriesToolResult {
  success: boolean;
  memories?: Array<{
    id: string;
    category: MemoryCategory;
    topic: string;
    content: string;
    confidence: number;
    source: string;
    tags: string[];
    /** UTC calendar day the fact was recorded (`createdAt`). */
    recordedAt: string;
    /** Day the fact began to hold, when its writer named one. */
    since?: string;
    /** Day a newer memory replaced this one; only on a record read through `asOf`. */
    replacedAt?: string;
    /** What this memory replaced, newest first. */
    replaced?: Array<{ content: string; recordedAt: string; replacedAt: string }>;
    /** Topic of the hit this memory is on the same theme as; it did not match the query itself. */
    relatedTo?: string;
  }>;
  totalCount: number;
  message?: string;
  error?: string;
}

// ---------------------------------------------------------------------------
// Tool parameters schema (for documentation)
// ---------------------------------------------------------------------------

export const recallMemoriesToolParams = {
  type: "object",
  properties: {
    query: {
      type: "string",
      description: "Search term to find relevant memories"
    },
    category: {
      type: "string",
      enum: ["project-structure", "decision", "convention", "fact", "context", "preference"],
      description: "Filter by memory category"
    },
    maxResults: {
      type: "number",
      minimum: 1,
      maximum: 50,
      default: 10,
      description: "Maximum number of results to return"
    },
    minConfidence: {
      type: "number",
      minimum: 0.0,
      maximum: 1.0,
      default: DEFAULT_RECALL_MIN_CONFIDENCE,
      description: "Minimum confidence threshold"
    },
    asOf: {
      type: "string",
      description: "YYYY-MM-DD: recall what held on that day, replaced memories included"
    }
  }
} as const;

export interface RecallMemoriesInput {
  query?: string;
  category?: MemoryCategory | undefined;
  maxResults?: number;
  minConfidence?: number;
  /** `YYYY-MM-DD`: read what held on that day instead of what is live now. */
  asOf?: string;
}

// ---------------------------------------------------------------------------
// RecallMemoriesTool — agent tool implementation
// ---------------------------------------------------------------------------

type RecalledMemory = NonNullable<RecallMemoriesToolResult["memories"]>[number];

function toRecallMemoryItem(m: MemoryRecord, earlier: readonly MemoryRecord[]): RecalledMemory {
  const replaced = earlier
    .filter((previous) => !sameFactText(previous, m))
    .slice(0, MAX_EARLIER_VERSIONS)
    .map((previous) => ({
      content: trimMemoryContentToSentence(previous.content),
      recordedAt: formatMemoryRecordedDay(previous.createdAt),
      replacedAt: formatMemoryRecordedDay(previous.deletedAt ?? 0)
    }));
  return {
    id: m.id,
    category: m.category,
    topic: m.topic,
    content: m.content,
    confidence: m.confidence,
    source: m.source,
    tags: m.tags,
    recordedAt: formatMemoryRecordedDay(m.createdAt),
    ...(m.validFrom !== undefined ? { since: formatMemoryRecordedDay(m.validFrom) } : {}),
    ...(m.state === "superseded" && m.deletedAt !== undefined
      ? { replacedAt: formatMemoryRecordedDay(m.deletedAt) }
      : {}),
    ...(replaced.length > 0 ? { replaced } : {})
  };
}

export class RecallMemoriesTool {
  private readonly service: MemoryService;
  private readonly workspaceHashes: string[];

  constructor(options: {
    service: MemoryService;
    workspaceHash: string;
    workspaceHashes?: string[];
  }) {
    this.service = options.service;
    this.workspaceHashes = normalizeWorkspaceHashes(options.workspaceHash, options.workspaceHashes);
  }

  /**
   * Execute the recall_memories tool.
   * Queries stored knowledge with optional search, filtering, and ranking.
   */
  execute(input: RecallMemoriesInput): RecallMemoriesToolResult {
    try {
      let memories: MemoryRecord[];
      const maxResults = input.maxResults ?? 10;
      const day = input.asOf === undefined ? undefined : parseMemoryDay(input.asOf);
      if (input.asOf !== undefined && day === undefined) {
        return { success: false, totalCount: 0, error: "asOf must be a YYYY-MM-DD day." };
      }
      // The whole named day counts: read at its last millisecond.
      const asOf = day === undefined ? undefined : day + MEMORY_DAY_MS - 1;

      // Determine search vs list approach
      if (input.query) {
        memories = this.workspaceHashes.flatMap((workspaceHash) => {
          const searchQuery: Parameters<typeof this.service.search>[0] = {
            workspaceHash,
            searchTerm: input.query!,
            minConfidence: input.minConfidence ?? DEFAULT_RECALL_MIN_CONFIDENCE,
            maxResults,
            ...(asOf !== undefined ? { asOf } : {})
          };

          if (input.category !== undefined) {
            searchQuery.category = input.category;
          }

          return this.service.search(searchQuery).results;
        });
      } else {
        memories = this.workspaceHashes.flatMap((workspaceHash) => {
          const filters: Parameters<typeof this.service.list>[0] = {
            workspaceHash,
            minConfidence: input.minConfidence ?? DEFAULT_RECALL_MIN_CONFIDENCE,
            maxResults,
            ...(asOf !== undefined ? { asOf } : {})
          };

          if (input.category) {
            filters.category = input.category;
          }

          return this.service.list(filters).results;
        });
      }

      memories = rankMemoryRecords(mergeMemoryRecords(memories), input.query).slice(0, maxResults);
      // Touch-on-use: recalled memories stay protected from stale demotion.
      this.service.markUsed(memories.map((m) => m.id));

      if (memories.length === 0) {
        return {
          success: true,
          totalCount: 0,
          memories: [],
          message:
            asOf === undefined
              ? "No memories stored for this workspace yet. Use extract_memory to save project facts, decisions, and conventions."
              : `No stored memory held on ${input.asOf}.`
        };
      }

      return {
        success: true,
        totalCount: memories.length,
        memories: memories.map((memory) => this.toItem(memory))
      };
    } catch (error) {
      return {
        success: false,
        totalCount: 0,
        error: unknownErrorMessage(error, "Unknown error occurred")
      };
    }
  }

  /**
   * Hybrid recall: lexical (FTS/BM25) result fused with semantic similarity
   * via Reciprocal Rank Fusion when an embedding model is configured.
   * Degrades transparently to the plain lexical result otherwise.
   */
  async executeHybrid(input: RecallMemoriesInput): Promise<RecallMemoriesToolResult> {
    const lexical = this.execute(input);
    const embeddings = this.service.embeddings;
    // A replaced record keeps no vector, so a read of the past is keyword-only.
    if (!input.query || input.asOf !== undefined || !embeddings?.isEnabled() || !lexical.success) {
      return lexical;
    }
    return this.withRelated(await this.fuseWithSemantic(input, input.query, lexical), input);
  }

  /** The lexical result fused with the semantic ranking; the lexical result when that half is unavailable. */
  private async fuseWithSemantic(
    input: RecallMemoriesInput,
    query: string,
    lexical: RecallMemoriesToolResult
  ): Promise<RecallMemoriesToolResult> {
    const embeddings = this.service.embeddings;

    try {
      const maxResults = input.maxResults ?? 10;
      const semanticScores = await withLearnedDeadline(
        opClass("embed", "memory-recall"),
        failOpenBounds(HYBRID_RECALL_DEADLINE_MS),
        () => embeddings.semanticSearch(query, this.workspaceHashes, maxResults * 2),
        null
      );
      if (semanticScores === null || semanticScores.size === 0) return lexical;

      // Collect candidate records: lexical hits + semantic-only hits.
      const minConfidence = input.minConfidence ?? DEFAULT_RECALL_MIN_CONFIDENCE;
      const byId = new Map<string, MemoryRecord>();
      for (const entry of lexical.memories ?? []) {
        const record = this.service.getById(entry.id);
        if (record) byId.set(record.id, record);
      }
      for (const memoryId of semanticScores.keys()) {
        if (byId.has(memoryId)) continue;
        const record = this.service.getById(memoryId);
        if (!record || record.confidence < minConfidence) continue;
        if (input.category && record.category !== input.category) continue;
        byId.set(record.id, record);
      }

      // Reciprocal Rank Fusion (shared retrieval/hybrid-fusion, k=60).
      const lexicalOrder = (lexical.memories ?? []).map((m) => m.id);
      const semanticOrder = [...semanticScores.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([id]) => id);
      const fused = sortByRrf([...byId.values()], (m) => m.id, [lexicalOrder, semanticOrder]).slice(
        0,
        maxResults
      );

      this.service.markUsed(fused.map((m) => m.id));
      return {
        success: true,
        totalCount: fused.length,
        memories: fused.map((memory) => this.toItem(memory))
      };
    } catch {
      // Embedding server hiccup — the lexical result is still good.
      return lexical;
    }
  }

  /**
   * One step along: memories on the same theme as the best hits that the query
   * did not match, appended after the hits and marked with the hit they belong
   * to. A failure here leaves the result as it was.
   */
  private async withRelated(
    result: RecallMemoriesToolResult,
    input: RecallMemoriesInput
  ): Promise<RecallMemoriesToolResult> {
    const hits = result.memories ?? [];
    if (!result.success || hits.length === 0) return result;
    try {
      const sources = hits.slice(0, RELATED_FROM_TOP_HITS);
      const neighbours = await this.service.embeddings.relatedTo(
        sources.map((hit) => hit.id),
        this.workspaceHashes,
        MAX_RELATED_RECALLED
      );
      const minConfidence = input.minConfidence ?? DEFAULT_RECALL_MIN_CONFIDENCE;
      const shown = new Set(hits.map((hit) => hit.id));
      const added: RecalledMemory[] = [];
      for (const source of sources) {
        for (const { memoryId } of neighbours.get(source.id) ?? []) {
          if (added.length >= MAX_RELATED_RECALLED) break;
          if (shown.has(memoryId)) continue;
          const record = this.service.getById(memoryId);
          if (!record || record.state !== "live" || record.confidence < minConfidence) continue;
          if (input.category && record.category !== input.category) continue;
          shown.add(memoryId);
          added.push({ ...this.toItem(record), relatedTo: source.topic });
        }
      }
      if (added.length === 0) return result;
      return { ...result, totalCount: hits.length + added.length, memories: [...hits, ...added] };
    } catch (error) {
      noteSuppressedError("recall-memories-tool.withRelated", error, "best-effort");
      return result;
    }
  }

  /** A live memory carries what it replaced; a replaced one is itself the earlier version. */
  private toItem(memory: MemoryRecord): RecalledMemory {
    const earlier =
      memory.state === "live" ? this.service.replacedBy(memory.id, MAX_EARLIER_VERSIONS * 2) : [];
    return toRecallMemoryItem(memory, earlier);
  }

  /** Get memories suitable for context injection */
  getContextMemories(options?: {
    maxTokens?: number;
    categories?: MemoryCategory[];
    minConfidence?: number;
    maxResults?: number;
  }) {
    const maxTokens = options?.maxTokens ?? 2000;
    const maxResults = options?.maxResults ?? 10;
    const collected = this.workspaceHashes.flatMap((workspaceHash) => {
      return this.service.getMemoriesForContext(workspaceHash, options).memories;
    });
    const memories = rankMemoryRecords(mergeMemoryRecords(collected)).slice(0, maxResults);
    const selected: MemoryRecord[] = [];
    let estimatedTokens = 0;

    for (const memory of memories) {
      const memoryTokens = Math.max(16, countTokens(memory.content));
      if (estimatedTokens + memoryTokens > maxTokens && selected.length > 0) break;
      selected.push(memory);
      estimatedTokens += memoryTokens;
    }

    return {
      memories: selected,
      estimatedTokens,
      categoriesIncluded: [...new Set(selected.map((memory) => memory.category))]
    };
  }

  /** Get the tool name */
  getName(): string {
    return "recall_memories";
  }

  /** Get a human-readable description for the agent */
  getDescription(): string {
    return `Search and retrieve stored memories from previous sessions. Use this to recall project context, decisions made previously, coding conventions, or facts about the codebase. Can search by keyword or filter by category.`;
  }
}
