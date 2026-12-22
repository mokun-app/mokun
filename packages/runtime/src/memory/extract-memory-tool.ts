/**
 * Memory artifacts — extract_memory tool for agents.
 *
 * Allows the agent to save facts, decisions, and conventions during coding sessions.
 */

import type { CreateMemoryInput, MemoryRecord } from "./types.js";
import { type MemoryService } from "./memory-service.js";
import { parseMemoryDay } from "./memory-record-format.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

// ---------------------------------------------------------------------------
// Tool definition (shape compatible with ToolRegistry)
// ---------------------------------------------------------------------------

export interface ExtractMemoryToolResult {
  success: boolean;
  record?: MemoryRecord;
  /** True when the save re-confirmed an existing near-duplicate memory instead of inserting. */
  confirmedExisting?: boolean;
  duplicates?: Array<{ id: string; topic: string; content: string }>;
  contradiction?: {
    action: "review" | "overwrite" | "keep-both";
    conflicts: Array<{ id: string; topic: string; content: string }>;
  };
  /** IDs of older memories auto-retired by recency-wins supersession. */
  superseded?: string[];
  /** Memories about the same theme that stay stored beside the new one. */
  related?: Array<{ id: string; topic: string }>;
  /** `since` was given but is no past calendar day: the memory was saved without it. */
  sinceLeftOut?: true;
  error?: string;
}

/** One memory as the tool receives it. */
export interface ExtractMemoryItem {
  category: CreateMemoryInput["category"];
  topic: string;
  content: string;
  confidence?: number | undefined;
  tags?: string[] | undefined;
  /** `YYYY-MM-DD` day the fact began to hold; anything else is not a date and is left out. */
  since?: string | undefined;
  /** The content repeats what the saving run took in from outside; decided by the host, never by the model. */
  fromOutsideContent?: boolean | undefined;
}

// ---------------------------------------------------------------------------
// Tool parameters schema (for documentation)
// ---------------------------------------------------------------------------

export const extractMemoryToolParams = {
  type: "object",
  properties: {
    category: {
      // Mirrors tools/definitions/memory-tools.ts (the live schema) — keep in sync.
      type: "string",
      enum: ["project-structure", "decision", "convention", "fact", "context", "preference"],
      description: "Category of the memory being stored"
    },
    topic: {
      type: "string",
      description: "Short descriptive label (e.g., 'auth-module-location')"
    },
    content: {
      type: "string",
      description: "The actual memory content (markdown-friendly)"
    },
    confidence: {
      type: "number",
      minimum: 0.0,
      maximum: 1.0,
      description: "Confidence score (0-1). Default: 0.7 for agent, 1.0 for user"
    },
    tags: {
      type: "array",
      items: { type: "string" },
      description: "Searchable tags to categorize the memory"
    },
    since: {
      type: "string",
      description: "YYYY-MM-DD the fact began to hold, when the user gave a date"
    }
  },
  required: ["category", "topic", "content"]
} as const;

// ---------------------------------------------------------------------------
// ExtractMemoryTool — agent tool implementation
// ---------------------------------------------------------------------------

export class ExtractMemoryTool {
  private readonly service: MemoryService;
  private readonly workspaceHash: string;
  private readonly sessionId: string;

  constructor(options: { service: MemoryService; workspaceHash: string; sessionId: string }) {
    this.service = options.service;
    this.workspaceHash = options.workspaceHash;
    this.sessionId = options.sessionId;
  }

  /**
   * Execute the extract_memory tool.
   * Saves a memory record with quality checks (deduplication, contradiction detection).
   */
  private createInputOf(input: ExtractMemoryItem): CreateMemoryInput {
    const createInput: CreateMemoryInput = {
      workspaceHash: this.workspaceHash,
      sessionId: this.sessionId,
      category: input.category,
      topic: input.topic,
      content: input.content,
      source: "agent-tool"
    };
    if (input.confidence !== undefined) createInput.confidence = input.confidence;
    if (input.tags !== undefined && input.tags.length > 0) createInput.tags = input.tags;
    const validFrom = parseMemoryDay(input.since);
    if (validFrom !== undefined && validFrom <= Date.now()) createInput.validFrom = validFrom;
    if (input.fromOutsideContent === true) createInput.fromOutsideContent = true;
    return createInput;
  }

  execute(input: ExtractMemoryItem): ExtractMemoryToolResult {
    try {
      const createInput = this.createInputOf(input);

      const result = this.service.create(createInput);

      const response: ExtractMemoryToolResult = {
        success: true,
        record: result.record
      };
      if (input.since?.trim() && createInput.validFrom === undefined) response.sinceLeftOut = true;

      if (result.duplicates !== undefined && result.duplicates.length > 0) {
        response.duplicates = result.duplicates.map((d) => ({
          id: d.id,
          topic: d.topic,
          content: d.content.slice(0, 200)
        }));
      }

      if (result.contradiction !== undefined) {
        response.contradiction = {
          action: result.contradiction.suggestedAction,
          conflicts: result.contradiction.conflictingRecords.map((c) => ({
            id: c.id,
            topic: c.topic,
            content: c.content.slice(0, 200)
          }))
        };
      }

      if (result.superseded !== undefined && result.superseded.length > 0) {
        response.superseded = result.superseded;
      }

      return response;
    } catch (error) {
      return {
        success: false,
        error: unknownErrorMessage(error, "Unknown error occurred")
      };
    }
  }

  /**
   * Execute a batch of memory saves in one tool call.
   *
   * Saving memories one-per-LLM-turn is the slow path: every extra turn is a
   * full provider round trip (non-streaming on most local profiles). Batch
   * mode lets the model persist its entire end-of-task knowledge in a single
   * call. Items are validated independently — one bad item never blocks the
   * rest of the batch.
   */
  executeBatch(inputs: Array<ExtractMemoryItem>): {
    success: boolean;
    savedCount: number;
    results: ExtractMemoryToolResult[];
  } {
    const results = inputs.map((input) => this.execute(input));
    const savedCount = results.filter((r) => r.success).length;
    return {
      success: savedCount > 0,
      savedCount,
      results
    };
  }

  /**
   * Async variant with SEMANTIC write-time dedup: a paraphrase of an existing
   * memory re-confirms it (lastValidatedAt + capped confidence bump) instead
   * of inserting a near-copy. Preferred for all agent/auto-extraction paths;
   * the sync execute() remains for callers without an event loop to spare.
   */
  async executeWithDedup(input: ExtractMemoryItem): Promise<ExtractMemoryToolResult> {
    try {
      const createInput = this.createInputOf(input);

      const result = await this.service.createWithSemanticDedup(createInput);

      const response: ExtractMemoryToolResult = {
        success: true,
        record: result.record
      };
      if (input.since?.trim() && createInput.validFrom === undefined) response.sinceLeftOut = true;
      if (result.confirmedExisting) response.confirmedExisting = true;
      if (result.duplicates !== undefined && result.duplicates.length > 0) {
        response.duplicates = result.duplicates.map((d) => ({
          id: d.id,
          topic: d.topic,
          content: d.content.slice(0, 200)
        }));
      }
      if (result.contradiction !== undefined) {
        response.contradiction = {
          action: result.contradiction.suggestedAction,
          conflicts: result.contradiction.conflictingRecords.map((c) => ({
            id: c.id,
            topic: c.topic,
            content: c.content.slice(0, 200)
          }))
        };
      }
      if (result.superseded !== undefined && result.superseded.length > 0) {
        response.superseded = result.superseded;
      }
      if (result.related !== undefined && result.related.length > 0) {
        response.related = result.related.map((r) => ({ id: r.id, topic: r.topic }));
      }
      return response;
    } catch (error) {
      return {
        success: false,
        error: unknownErrorMessage(error, "Unknown error occurred")
      };
    }
  }

  /** Batch variant of {@link executeWithDedup} — sequential so near-dups within one batch collapse too. */
  async executeBatchWithDedup(
    inputs: Array<ExtractMemoryItem>
  ): Promise<{ success: boolean; savedCount: number; results: ExtractMemoryToolResult[] }> {
    const results: ExtractMemoryToolResult[] = [];
    for (const input of inputs) {
      results.push(await this.executeWithDedup(input));
    }
    const savedCount = results.filter((r) => r.success).length;
    return { success: savedCount > 0, savedCount, results };
  }

  /** Get the tool name */
  getName(): string {
    return "extract_memory";
  }

  /** Get a human-readable description for the agent */
  getDescription(): string {
    return `Extract and store knowledge from the current conversation. Use this to save important facts, decisions, conventions, preferences, or context that should persist across sessions. Categories: project-structure, decision, convention, fact, context, preference.`;
  }
}
