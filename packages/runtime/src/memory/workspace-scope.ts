import type { MemoryRecord } from "./types.js";
import { countTokens } from "../utils/tokenizer.js";
import { searchTerms } from "../utils/text-segmentation.js";

/**
 * Bucket of legacy memories whose origin workspace cannot be resolved. Never
 * written and never read implicitly; a workspace reads it only through an
 * explicit read-only link.
 */
export const LEGACY_UNSCOPED_WORKSPACE_HASH = "global-user";

/**
 * Read scope: the workspace's own hash plus the explicitly linked ones.
 * Nothing is visible everywhere — an unlinked workspace never reads another's.
 */
export function normalizeWorkspaceHashes(primary: string, linkedHashes?: string[]): string[] {
  const hashes = [primary, ...(linkedHashes ?? [])]
    .map((hash) => hash.trim())
    .filter((hash) => hash.length > 0);
  return Array.from(new Set(hashes));
}

export function mergeMemoryRecords(memories: MemoryRecord[]): MemoryRecord[] {
  const byId = new Map<string, MemoryRecord>();

  for (const memory of memories) {
    const existing = byId.get(memory.id);
    if (!existing || memory.confidence > existing.confidence) {
      byId.set(memory.id, memory);
    }
  }

  return Array.from(byId.values());
}

export function rankMemoryRecords(memories: MemoryRecord[], query?: string): MemoryRecord[] {
  const queryTokens = query ? searchTerms(query, 16) : [];

  if (queryTokens.length === 0) {
    return [...memories].sort((a, b) => {
      if (b.confidence !== a.confidence) return b.confidence - a.confidence;
      return b.createdAt - a.createdAt;
    });
  }

  // Token-overlap relevance: topic hits weigh double content hits. This makes
  // multi-word queries ("fix the auth flow") rank partially-matching memories
  // instead of requiring the whole phrase as one substring. Words come from
  // the ICU segmenter (CJK/Thai split into words), and each word is weighted
  // by its rarity across the candidates — a word found in most memories
  // ("the", "die", "的") carries almost nothing, in any language, without a
  // stopword list.
  const texts = memories.map((memory) => ({
    topic: memory.topic.toLowerCase(),
    content: memory.content.toLowerCase(),
    tags: memory.tags.join(" ").toLowerCase()
  }));
  const weights = queryTokens.map((token) => {
    const documentFrequency = texts.filter(
      (text) =>
        text.topic.includes(token) || text.content.includes(token) || text.tags.includes(token)
    ).length;
    return Math.log(1 + memories.length / (1 + documentFrequency));
  });
  const scored = memories.map((memory, index) => {
    const text = texts[index]!;
    let score = 0;
    queryTokens.forEach((token, tokenIndex) => {
      const weight = weights[tokenIndex]!;
      if (text.topic.includes(token)) score += 2 * weight;
      if (text.tags.includes(token)) score += 1.5 * weight;
      if (text.content.includes(token)) score += weight;
    });
    return { memory, score };
  });

  return scored
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.memory.confidence !== a.memory.confidence) {
        return b.memory.confidence - a.memory.confidence;
      }
      return b.memory.createdAt - a.memory.createdAt;
    })
    .map((entry) => entry.memory);
}

export function selectMemoryRecordsForBudget(
  memories: MemoryRecord[],
  options: { maxTokens: number; maxResults: number }
): { memories: MemoryRecord[]; estimatedTokens: number } {
  const selected: MemoryRecord[] = [];
  let estimatedTokens = 0;

  for (const memory of memories) {
    if (selected.length >= options.maxResults) break;
    const memoryTokens = Math.max(16, countTokens(memory.content));
    if (estimatedTokens + memoryTokens > options.maxTokens && selected.length > 0) {
      break;
    }
    selected.push(memory);
    estimatedTokens += memoryTokens;
  }

  return { memories: selected, estimatedTokens };
}
