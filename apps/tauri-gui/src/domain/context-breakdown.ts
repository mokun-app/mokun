/**
 * The runtime's `contextBreakdown` state key: what the prompt is made of, per part. The runtime
 * already scales the parts to add up to `contextTokens`, so a client never rescales, re-sorts or
 * classifies. A kind it does not know is skipped; an item key it does not know is kept and worded
 * generically, so a newer runtime's line does not vanish from its part.
 */
import { isRecord } from "./is-record.js";

export const CONTEXT_PART_KINDS = [
  "system",
  "tools",
  "context",
  "conversation",
  "toolResults",
  "attachments"
] as const;

export type ContextPartKind = (typeof CONTEXT_PART_KINDS)[number];

const KNOWN_KINDS: ReadonlySet<string> = new Set(CONTEXT_PART_KINDS);

export interface ContextItem {
  key: string;
  tokens: number;
  /** Tools offered, calls made, skill bodies, images or, for `otherTools`, tool names folded in. */
  count?: number;
}

export interface ContextPart {
  kind: ContextPartKind;
  tokens: number;
  items: ContextItem[];
}

export interface ContextBreakdown {
  totalTokens: number;
  /** Prompt size at which older history is compacted. */
  compactAtTokens: number;
  parts: ContextPart[];
}

/** Keys with a fixed label; `mcp:<server>` and `tool:<name>` carry a name instead. */
export const CONTEXT_ITEM_KEYS = [
  "rules",
  "project",
  "builtin",
  "memory",
  "skills",
  "sessionContext",
  "notices",
  "user",
  "assistant",
  "toolCalls",
  "reasoning",
  "summary",
  "otherTools",
  "images"
] as const;

const FIXED_ITEM_KEYS: ReadonlySet<string> = new Set(CONTEXT_ITEM_KEYS);

export function isFixedItemKey(key: string): key is (typeof CONTEXT_ITEM_KEYS)[number] {
  return FIXED_ITEM_KEYS.has(key);
}

function tokenCount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function readItem(value: unknown): ContextItem | null {
  if (!isRecord(value) || typeof value.key !== "string" || value.key === "") return null;
  const tokens = tokenCount(value.tokens);
  if (tokens === null) return null;
  const count = tokenCount(value.count);
  return count === null ? { key: value.key, tokens } : { key: value.key, tokens, count };
}

function readPart(value: unknown): ContextPart | null {
  if (!isRecord(value) || typeof value.kind !== "string" || !KNOWN_KINDS.has(value.kind)) {
    return null;
  }
  const tokens = tokenCount(value.tokens);
  if (tokens === null) return null;
  const items = Array.isArray(value.items) ? value.items.flatMap((i) => readItem(i) ?? []) : [];
  return { kind: value.kind as ContextPartKind, tokens, items };
}

/** The decoded breakdown, or null for an absent, cleared or malformed value; never throws. */
export function readContextBreakdown(value: unknown): ContextBreakdown | null {
  if (!isRecord(value) || !Array.isArray(value.parts)) return null;
  const totalTokens = tokenCount(value.totalTokens);
  const compactAtTokens = tokenCount(value.compactAtTokens);
  if (totalTokens === null || compactAtTokens === null) return null;
  const parts = value.parts.flatMap((part) => readPart(part) ?? []);
  return { totalTokens, compactAtTokens, parts };
}
