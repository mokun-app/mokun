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
import { formatMemoryRecordedDay } from "./memory-record-format.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

/**
 * Prior budget for the semantic half of hybrid recall. A cold or busy embedding
 * model must degrade the tool to its lexical result, never hang the agent
 * turn (the tool path tolerates slightly more latency than the per-submit
 * injector, hence the wider budget).
 * @provenance prior
 */
const HYBRID_RECALL_DEADLINE_MS = 2_500;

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
    }
  }
} as const;

// ---------------------------------------------------------------------------
// RecallMemoriesTool — agent tool implementation
// ---------------------------------------------------------------------------

function toRecallMemoryItem(
  m: MemoryRecord
): NonNullable<RecallMemoriesToolResult["memories"]>[number] {
  return {
    id: m.id,
    category: m.category,
    topic: m.topic,
    content: m.content,
    confidence: m.confidence,
    source: m.source,
    tags: m.tags,
    recordedAt: formatMemoryRecordedDay(m.createdAt)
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
  execute(input: {
    query?: string;
    category?: MemoryCategory | undefined;
    maxResults?: number;
    minConfidence?: number;
  }): RecallMemoriesToolResult {
    try {
      let memories: MemoryRecord[];
      const maxResults = input.maxResults ?? 10;

      // Determine search vs list approach
      if (input.query) {
        memories = this.workspaceHashes.flatMap((workspaceHash) => {
          const searchQuery: Parameters<typeof this.service.search>[0] = {
            workspaceHash,
            searchTerm: input.query!,
            minConfidence: input.minConfidence ?? DEFAULT_RECALL_MIN_CONFIDENCE,
            maxResults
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
            maxResults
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
            "No memories stored for this workspace yet. Use extract_memory to save project facts, decisions, and conventions."
        };
      }

      return {
        success: true,
        totalCount: memories.length,
        memories: memories.map(toRecallMemoryItem)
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
  async executeHybrid(input: {
    query?: string;
    category?: MemoryCategory | undefined;
    maxResults?: number;
    minConfidence?: number;
  }): Promise<RecallMemoriesToolResult> {
    const lexical = this.execute(input);
    const embeddings = this.service.embeddings;
    if (!input.query || !embeddings?.isEnabled() || !lexical.success) {
      return lexical;
    }

    try {
      const { query } = input;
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
        memories: fused.map(toRecallMemoryItem)
      };
    } catch {
      // Embedding server hiccup — the lexical result is still good.
      return lexical;
    }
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
