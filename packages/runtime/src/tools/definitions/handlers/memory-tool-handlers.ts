import { ExtractMemoryTool } from "../../../memory/extract-memory-tool.js";
import { RecallMemoriesTool } from "../../../memory/recall-memories-tool.js";
import type { MemoryService } from "../../../memory/memory-service.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import { textRepeatsOutsideContent } from "../../../utils/tool-call-context.js";

const MEMORY_TOOL_NAMES = new Set(["extract_memory", "recall_memories"]);

export interface MemoryToolDeps {
  memoryService?: MemoryService;
  /**
   * Live switch: the general Mokun Chat space keeps memory off until the user
   * opts in, and the tool surface never changes with it (KV prefix).
   */
  memoryAvailable?: () => boolean;
  /**
   * A save while memory is off asks the user once whether to turn it on:
   * `enabled` (the switch is on now), `declined` (the user said no), `unasked`
   * (the host did not ask). The model's own save call is the trigger.
   */
  offerMemory?: () => Promise<MemoryOfferVerdict>;
  workspaceHash?: string;
  memoryWorkspaceHashes?: string[];
  sessionId?: string;
}

export type MemoryOfferVerdict = "enabled" | "declined" | "unasked";

const VALID_CATEGORIES = [
  "project-structure",
  "decision",
  "convention",
  "fact",
  "context",
  "preference"
] as const;

type MemoryCategory = (typeof VALID_CATEGORIES)[number];

function normalizeCategory(raw: unknown): MemoryCategory {
  const cat = typeof raw === "string" ? raw.toLowerCase().replace(/_/g, "-").trim() : "fact";
  return (VALID_CATEGORIES.includes(cat as MemoryCategory) ? cat : "fact") as MemoryCategory;
}

function memoryOffResult(declined: boolean): string {
  return JSON.stringify({
    success: false,
    error: `Memory is off in general chats: nothing was saved or recalled. ${
      declined
        ? "The user chose not to turn memory on."
        : "The user can turn it on in Settings › Memory & search."
    }`
  });
}

async function offerVerdict(deps: MemoryToolDeps): Promise<MemoryOfferVerdict> {
  if (!deps.offerMemory) return "unasked";
  try {
    return await deps.offerMemory();
  } catch (error) {
    noteSuppressedError("memory-tool-handlers.offerMemory", error, "best-effort");
    return "unasked";
  }
}

/** Every well-formed entry of `memories`, saved with one duplicate check over the batch. */
async function saveMemoryBatch(
  extractTool: ExtractMemoryTool,
  memories: unknown[]
): Promise<string> {
  const items = memories
    .filter(
      (m): m is Record<string, unknown> =>
        !!m &&
        typeof m === "object" &&
        typeof (m as Record<string, unknown>).topic === "string" &&
        typeof (m as Record<string, unknown>).content === "string"
    )
    .map((m) => ({
      category: normalizeCategory(m.category),
      topic: m.topic as string,
      content: m.content as string,
      confidence: typeof m.confidence === "number" ? m.confidence : undefined,
      tags: Array.isArray(m.tags) ? (m.tags as string[]) : undefined,
      since: typeof m.since === "string" ? m.since : undefined,
      fromOutsideContent: textRepeatsOutsideContent(m.content as string)
    }));
  if (items.length === 0) {
    return JSON.stringify({
      success: false,
      savedCount: 0,
      error: "No valid memories in batch — each item needs topic and content."
    });
  }
  const batch = await extractTool.executeBatchWithDedup(items);
  const skipped = memories.length - items.length;
  return JSON.stringify({
    success: batch.success,
    savedCount: batch.savedCount,
    ...(skipped > 0 ? { skippedInvalid: skipped } : {}),
    results: batch.results.map((r) => ({
      success: r.success,
      ...(r.record ? { id: r.record.id, topic: r.record.topic } : {}),
      ...(r.confirmedExisting ? { confirmedExisting: true } : {}),
      ...(r.duplicates ? { duplicates: r.duplicates } : {}),
      ...(r.contradiction ? { contradiction: r.contradiction } : {}),
      ...(r.superseded ? { superseded: r.superseded } : {}),
      ...(r.related ? { related: r.related } : {}),
      ...(r.sinceLeftOut ? { sinceLeftOut: true } : {}),
      ...(r.error ? { error: r.error } : {})
    }))
  });
}

/** `extract_memory`; null without a memory service, so the call is answered as unsupported. */
async function saveMemories(
  args: Record<string, unknown>,
  deps: MemoryToolDeps
): Promise<string | null> {
  const { memoryService, workspaceHash, sessionId } = deps;
  // Preserve prior fallthrough: without a service this tool was "Unsupported".
  if (!memoryService) return null;
  const extractTool = new ExtractMemoryTool({
    service: memoryService,
    workspaceHash: workspaceHash!,
    sessionId: sessionId!
  });

  // Batch mode: save every memory in ONE tool call. One call per memory is
  // the slow path — each extra call costs a full LLM round trip.
  if (Array.isArray(args.memories) && args.memories.length > 0) {
    return saveMemoryBatch(extractTool, args.memories as unknown[]);
  }

  if (typeof args.topic !== "string" || typeof args.content !== "string") {
    return JSON.stringify({
      success: false,
      error:
        "extract_memory needs a `memories` array of {category, topic, content} items (one item for a single memory)."
    });
  }

  return JSON.stringify(
    await extractTool.executeWithDedup({
      category: normalizeCategory(args.category),
      topic: args.topic,
      content: args.content,
      confidence: typeof args.confidence === "number" ? args.confidence : undefined,
      tags: Array.isArray(args.tags) ? (args.tags as string[]) : undefined,
      since: typeof args.since === "string" ? args.since : undefined,
      fromOutsideContent: textRepeatsOutsideContent(args.content)
    })
  );
}

/** `recall_memories`: hybrid search over the reachable memory. */
async function recallMemories(
  args: Record<string, unknown>,
  deps: MemoryToolDeps
): Promise<string> {
  const { memoryService, workspaceHash, memoryWorkspaceHashes } = deps;
  if (!memoryService) {
    return JSON.stringify({
      success: false,
      totalCount: 0,
      error: "Memory service not initialized"
    });
  }
  const recallTool = new RecallMemoriesTool({
    service: memoryService,
    workspaceHash: workspaceHash!,
    ...(memoryWorkspaceHashes ? { workspaceHashes: memoryWorkspaceHashes } : {})
  });
  const result = await recallTool.executeHybrid({
    ...(typeof args.query === "string" ? { query: args.query } : {}),
    ...(typeof args.category === "string" ? { category: args.category as never } : {}),
    ...(typeof args.maxResults === "number" ? { maxResults: args.maxResults } : {}),
    ...(typeof args.minConfidence === "number" ? { minConfidence: args.minConfidence } : {}),
    // An empty string is how a model leaves an optional key unset.
    ...(typeof args.asOf === "string" && args.asOf.trim() ? { asOf: args.asOf } : {})
  });
  return JSON.stringify(result);
}

/** Dispatch memory tools. Returns null when `name` is not handled here. */
export async function handleMemoryTool(
  name: string,
  args: Record<string, unknown>,
  deps: MemoryToolDeps
): Promise<string | null> {
  if (!MEMORY_TOOL_NAMES.has(name)) return null;

  if (deps.memoryAvailable?.() === false) {
    const verdict = name === "extract_memory" ? await offerVerdict(deps) : "unasked";
    if (verdict !== "enabled" || deps.memoryAvailable?.() === false) {
      return memoryOffResult(verdict === "declined");
    }
  }

  if (name === "extract_memory") return saveMemories(args, deps);

  if (name === "recall_memories") return recallMemories(args, deps);

  return null;
}
