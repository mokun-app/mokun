/**
 * Memory links — read-only cross-workspace recall.
 *
 * Class of concern: each workspace (chat project or code folder) owns its
 * writes and reads nothing else, unless the user explicitly links another
 * workspace for reading. This module owns the pure rules (normalize link
 * entries, primary-preferring selection). Path/hash resolution stays in CLI
 * (needs filesystem + index.json).
 */

import type { MemoryRecord } from "./types.js";
import { countTokens } from "../utils/tokenizer.js";

/** Hard cap so link graphs cannot flood the injection budget. */
export const MAX_MEMORY_LINKS = 8; // @provenance cap

/**
 * Normalize a `memoryLinks` array (chat-project manifest or code-workspace
 * settings; an entry is a chat project id, an absolute workspace folder or the
 * legacy bucket hash): trim, dedupe, drop self and the generic default-chat
 * scratch space, cap at {@link MAX_MEMORY_LINKS}.
 */
export function normalizeMemoryLinkIds(linkIds: unknown, selfProjectId?: string | null): string[] {
  if (!Array.isArray(linkIds)) return [];
  const self = selfProjectId?.trim() || "";
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of linkIds) {
    if (typeof raw !== "string") continue;
    const id = raw.trim();
    if (!id || id === "default-chat" || (self && id === self)) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= MAX_MEMORY_LINKS) break;
  }
  return out;
}

export function isForeignMemoryWorkspace(
  workspaceHash: string,
  primaryWorkspaceHash: string
): boolean {
  return workspaceHash !== primaryWorkspaceHash;
}

/**
 * Budget selection that keeps query ranking but caps how many slots linked
 * (non-primary) memories may occupy — own project stays first-class.
 */
export function selectMemoriesPreferringPrimary(
  ranked: MemoryRecord[],
  options: {
    primaryWorkspaceHash: string;
    maxTokens: number;
    maxResults: number;
    /** Max fraction of result slots for linked-project memories (default 0.35). */
    linkedSlotRatio?: number;
  }
): { memories: MemoryRecord[]; estimatedTokens: number } {
  const linkedSlotRatio = options.linkedSlotRatio ?? 0.35;
  const maxLinked = Math.max(1, Math.floor(options.maxResults * linkedSlotRatio));
  const selected: MemoryRecord[] = [];
  let estimatedTokens = 0;
  let linkedCount = 0;

  for (const memory of ranked) {
    if (selected.length >= options.maxResults) break;
    const foreign = isForeignMemoryWorkspace(memory.workspaceHash, options.primaryWorkspaceHash);
    if (foreign && linkedCount >= maxLinked) continue;

    const memoryTokens = Math.max(16, countTokens(memory.content));
    if (estimatedTokens + memoryTokens > options.maxTokens && selected.length > 0) {
      break;
    }
    selected.push(memory);
    estimatedTokens += memoryTokens;
    if (foreign) linkedCount += 1;
  }

  return { memories: selected, estimatedTokens };
}
