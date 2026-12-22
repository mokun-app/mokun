import type { MemoryService } from "../../memory/memory-service.js";
import { exportMemoriesMarkdown } from "../../memory/memory-export.js";
import { normalizeMemoryTags } from "../../memory/memory-store-schema.js";
import type { MemoryCategory } from "../../memory/types.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { asRecord } from "../../utils/unknown-record.js";
import type { IpcActionResult } from "../protocol.js";
import type { MemoryProcessorContext } from "./memory-processor.js";

/**
 * The memory a call acts on: the project named by `workspaceRoot` when the
 * host accepts it (its scope hash, its own on/off), else the focused chat's
 * service and the caller's `workspaceHash` as before.
 */
function memoryTarget(
  context: MemoryProcessorContext,
  workspaceRoot: string | undefined,
  workspaceHash: string | undefined
): { service: MemoryService | null; hash: string; named: boolean } {
  const named = workspaceRoot ? context.deps.projectMemoryFor?.(workspaceRoot) : undefined;
  if (named) return { service: named.memoryService, hash: named.workspaceHash, named: true };
  return {
    service: context.deps.memoryService ?? null,
    hash: context.resolveMemoryWorkspaceHash(workspaceHash),
    named: false
  };
}

/** A write by id lands only on a row of the named project. */
function ownsMemory(
  target: { service: MemoryService | null; hash: string; named: boolean },
  id: string
): boolean {
  return !target.named || target.service?.getById(id)?.workspaceHash === target.hash;
}

function listMemories(context: MemoryProcessorContext, params: unknown): IpcActionResult {
  const { workspaceHash, workspaceRoot, search, maxResults } = (params ?? {}) as {
    workspaceHash?: string;
    workspaceRoot?: string;
    search?: string;
    maxResults?: number;
  };
  const { service, hash: wh } = memoryTarget(context, workspaceRoot, workspaceHash);
  if (!service) return { handled: true, result: { memories: [], total: 0 } };
  // No confidence floor: liveness is carried by `state` (live_memories
  // view), not by confidence. Any floor here diverges
  // from the chips' COUNT predicate and produces "chips show counts, list
  // is empty" for low-confidence live rows.
  const result = search?.trim()
    ? service.search({
        workspaceHash: wh,
        searchTerm: search.trim(),
        maxResults: maxResults ?? 100,
        minConfidence: 0
      })
    : service.list({
        workspaceHash: wh,
        maxResults: maxResults ?? 100,
        minConfidence: 0
      });
  return { handled: true, result: { memories: result.results, total: result.totalCount } };
}

function deleteMemory(context: MemoryProcessorContext, params: unknown): IpcActionResult {
  const { id, hard, workspaceRoot } = (params ?? {}) as {
    id: string;
    hard?: boolean;
    workspaceRoot?: string;
  };
  const target = memoryTarget(context, workspaceRoot, undefined);
  const { service } = target;
  if (!service) {
    return { handled: true, result: { success: false, error: "Memory service not available" } };
  }
  if (!id) return { handled: true, result: { success: false, error: "id required" } };
  if (!ownsMemory(target, id)) {
    return { handled: true, result: { success: false, error: "Memory not found" } };
  }
  const ok = hard ? service.hardDelete(id) : service.softDelete(id, "Deleted by user");
  return { handled: true, result: { success: ok } };
}

function updateMemory(context: MemoryProcessorContext, params: unknown): IpcActionResult {
  const { id, topic, content, tags, confidence, workspaceRoot } = (params ?? {}) as {
    workspaceRoot?: string;
    id?: string;
    topic?: string;
    content?: string;
    tags?: string[];
    confidence?: number;
  };
  const target = memoryTarget(context, workspaceRoot, undefined);
  const { service } = target;
  if (!service) {
    return { handled: true, result: { success: false, error: "Memory service not available" } };
  }
  if (!id) return { handled: true, result: { success: false, error: "id required" } };
  if (!ownsMemory(target, id)) {
    return { handled: true, result: { success: false, error: "Memory not found" } };
  }
  const update: {
    id: string;
    topic?: string;
    content?: string;
    tags?: string[];
    confidence?: number;
  } = { id };
  if (typeof topic === "string") update.topic = topic;
  if (typeof content === "string") update.content = content;
  if (Array.isArray(tags)) update.tags = normalizeMemoryTags(tags);
  if (typeof confidence === "number") update.confidence = confidence;
  const memory = service.update(update);
  if (!memory) return { handled: true, result: { success: false, error: "Memory not found" } };
  return { handled: true, result: { success: true, memory } };
}

/** Session label of a memory the user typed in the app: no chat wrote it. */
const HAND_WRITTEN_SESSION = "hand-written";

function createMemory(context: MemoryProcessorContext, params: unknown): IpcActionResult {
  const { workspaceHash, workspaceRoot, category, topic, content, tags } = params as {
    workspaceHash?: string;
    workspaceRoot?: string;
    category: MemoryCategory;
    topic: string;
    content: string;
    tags?: string[];
  };
  const { service, hash } = memoryTarget(context, workspaceRoot, workspaceHash);
  if (!service) {
    return { handled: true, result: { success: false, error: "Memory service not available" } };
  }
  const memory = service.createByHand({
    workspaceHash: hash,
    sessionId: HAND_WRITTEN_SESSION,
    category,
    topic: topic.trim(),
    content: content.trim(),
    ...(Array.isArray(tags) ? { tags: normalizeMemoryTags(tags) } : {})
  });
  return { handled: true, result: { success: true, memory } };
}

/** The name the user gave the chat project at `workspaceRoot`, when it is one. */
function projectNameAt(
  context: MemoryProcessorContext,
  workspaceRoot: string | undefined
): string | undefined {
  if (!workspaceRoot) return undefined;
  for (const record of context.deps.listChatProjectRecords?.() ?? []) {
    const row = asRecord(record);
    if (row?.rootPath === workspaceRoot && typeof row.name === "string") {
      return row.name.trim() || undefined;
    }
  }
  return undefined;
}

async function exportMemories(
  context: MemoryProcessorContext,
  params: unknown
): Promise<IpcActionResult> {
  const { workspaceHash, workspaceRoot, title } = (params ?? {}) as {
    workspaceHash?: string;
    workspaceRoot?: string;
    title?: string;
  };
  const { service, hash } = memoryTarget(context, workspaceRoot, workspaceHash);
  if (!service) {
    return { handled: true, result: { success: false, error: "Memory service not available" } };
  }
  const heading = title?.trim() || projectNameAt(context, workspaceRoot) || "Memory";
  try {
    const exported = await exportMemoriesMarkdown(service, hash, heading);
    return { handled: true, result: { success: true, title: heading, ...exported } };
  } catch (error) {
    return { handled: true, result: { success: false, error: unknownErrorMessage(error) } };
  }
}

function clearMemories(context: MemoryProcessorContext, params: unknown): IpcActionResult {
  const { workspaceHash, workspaceRoot, hard } = (params ?? {}) as {
    workspaceHash?: string;
    workspaceRoot?: string;
    hard?: boolean;
  };
  const { service, hash: wh } = memoryTarget(context, workspaceRoot, workspaceHash);
  if (!service) {
    return { handled: true, result: { success: false, error: "Memory service not available" } };
  }
  // Same floorless predicate as listMemories — "Clear all" must reach every
  // row the chips count, or invisible rows survive the clear.
  const live = service.list({ workspaceHash: wh, maxResults: 100_000, minConfidence: 0 });
  let count = 0;
  for (const record of live.results) {
    const ok = hard
      ? service.hardDelete(record.id)
      : service.softDelete(record.id, "Cleared by user");
    if (ok) count++;
  }
  return { handled: true, result: { success: true, count } };
}

function getMemoryStats(context: MemoryProcessorContext, params: unknown): IpcActionResult {
  const { workspaceHash, workspaceRoot } = (params ?? {}) as {
    workspaceHash?: string;
    workspaceRoot?: string;
  };
  const { service, hash: wh } = memoryTarget(context, workspaceRoot, workspaceHash);
  if (!service) return { handled: true, result: { total: 0 } };
  return {
    handled: true,
    result: { ...service.getStatistics(wh), observability: service.getObservability() }
  };
}

const RECORD_ACTIONS: Record<
  string,
  (context: MemoryProcessorContext, params: unknown) => IpcActionResult | Promise<IpcActionResult>
> = {
  listMemories,
  deleteMemory,
  updateMemory,
  createMemory,
  exportMemories,
  clearMemories,
  getMemoryStats
};

/** The memory-record methods (list, add, edit, delete, export, clear, stats); `undefined` for any other. */
export function handleMemoryRecordAction(
  context: MemoryProcessorContext,
  method: string,
  params: unknown
): IpcActionResult | Promise<IpcActionResult> | undefined {
  return RECORD_ACTIONS[method]?.(context, params);
}
