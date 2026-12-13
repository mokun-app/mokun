import type { MemoryCategory } from "../../memory/types.js";

export type RecallKind = "pair" | "stale" | "plain";

export interface PackMemory {
  topic: string;
  category: MemoryCategory;
  confidence: number;
  /** Age at the time the pack is loaded. */
  ageDays: number;
  content: string;
  tags: string[];
}

export interface PackQuery {
  text: string;
  /** Topics of the memories that answer the query. */
  relevant: string[];
  /** `pair`: a stale and a newer memory state the same thing, the newer answers; `stale`: an old answer among fresher near-misses; `plain`: an ordinary lookup. */
  kind: RecallKind;
  ho: boolean;
}

export interface PackWorkspace {
  hash: string;
  memories: PackMemory[];
  queries: PackQuery[];
}

export function m(
  topic: string,
  category: MemoryCategory,
  confidence: number,
  ageDays: number,
  content: string,
  tags: string
): PackMemory {
  return { topic, category, confidence, ageDays, content, tags: tags.split(" ") };
}

export function q(text: string, relevant: string[], kind: RecallKind, ho = false): PackQuery {
  return { text, relevant, kind, ho };
}
