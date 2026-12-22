/**
 * Memory domain model behind `MemoryView` (Swift `MemoryView.swift` /
 * `MemoryViewRows.swift` helpers): the wire record reader, category colors,
 * the stats-driven category counts and the compact relative date. Pure — no
 * React.
 */

import { projectColorHex } from "../../domain/project-appearance.js";
import { paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export interface MemoryEntry {
  id: string;
  topic: string;
  content: string;
  tags: string[];
  confidence?: number;
  category?: string;
  createdAt?: number;
}

/** Session maintenance counters from runtime `getMemoryStats.observability`. */
export interface MemoryObservability {
  retrievals: number;
  writes: number;
  compactedMerges: number;
  superseded: number;
}

export function readMemoryObservability(value: unknown): MemoryObservability | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  const count = (key: string): number => (typeof record[key] === "number" ? record[key] : 0);
  return {
    retrievals: count("retrievals"),
    writes: count("writes"),
    compactedMerges: count("compactedMerges"),
    superseded: count("superseded")
  };
}

/** The categories a memory can be saved under, in the order the add form offers them (as on the Mac). */
export const MEMORY_CATEGORIES = [
  "fact",
  "decision",
  "convention",
  "preference",
  "context",
  "project-structure"
] as const;

export interface MemoryDraft {
  category: string;
  topic: string;
  content: string;
  tags: string[];
}

export interface MemoryActions {
  list: (search: string) => Promise<{
    memories: MemoryEntry[];
    total: number;
    /** Store-wide per-category counts (`getMemoryStats`); null when the runtime sent none. */
    byCategory?: Record<string, number> | null;
  }>;
  save: (
    id: string,
    fields: { topic: string; content: string; tags: string[] }
  ) => Promise<boolean>;
  /** Store a memory the user wrote by hand (runtime `createMemory`). */
  add: (fields: MemoryDraft) => Promise<boolean>;
  remove: (id: string) => Promise<boolean>;
  /** Save the project's memories as one Markdown file (runtime `exportMemories`); false when it failed. */
  exportMarkdown: () => Promise<boolean>;
  clearAll: () => Promise<{ cleared: number }>;
  stats?: () => Promise<MemoryObservability | null>;
}

export const MEMORY_SEARCH_DEBOUNCE_MS = 300;

export function readMemoryEntry(value: unknown): MemoryEntry | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== "string" || record.id.length === 0) return null;
  return {
    id: record.id,
    topic: typeof record.topic === "string" ? record.topic : "",
    content: typeof record.content === "string" ? record.content : "",
    tags: Array.isArray(record.tags)
      ? record.tags.filter((tag): tag is string => typeof tag === "string")
      : [],
    ...(typeof record.confidence === "number" ? { confidence: record.confidence } : {}),
    ...(typeof record.category === "string" ? { category: record.category } : {}),
    ...(typeof record.createdAt === "number" ? { createdAt: record.createdAt } : {})
  };
}

/**
 * `categoryColor` in `MemoryViewRows.swift`: category tints come from the
 * themed project palette (light/dark aware), never system colors.
 */
const CATEGORY_PALETTE: Record<string, string> = {
  decision: "plum",
  convention: "indigo",
  fact: "sage",
  context: "teal",
  mistake: "rose",
  preference: "terracotta"
};

export function memoryCategoryColor(category: string, mode: ThemeMode = "light"): string {
  if (category === "project-structure") return paletteFor(mode).accent;
  const paletteId = CATEGORY_PALETTE[category];
  return paletteId ? projectColorHex(paletteId, mode) : paletteFor(mode).inkMuted;
}

/**
 * Runtime `countByCategory` set (`memory-store.ts`) — the categories Swift's
 * filter strip shows from stats even at zero. Other categories appear only
 * when loaded records carry them.
 */
const STATS_CATEGORIES = [
  "project-structure",
  "decision",
  "convention",
  "fact",
  "context",
  "preference"
];

/** Runtime `getMemoryStats.byCategory`: the store's counts, not just the loaded rows. */
export function readMemoryByCategory(value: unknown): Record<string, number> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const counts: Record<string, number> = {};
  for (const [key, count] of Object.entries(value)) {
    if (typeof count === "number" && Number.isFinite(count)) counts[key] = count;
  }
  return Object.keys(counts).length > 0 ? counts : null;
}

/** Swift `categoryCounts`: the store's `byCategory` when known, else the loaded rows; count desc, then key asc. */
export function memoryCategoryCounts(
  entries: MemoryEntry[],
  byCategory: Record<string, number> | null = null
): Array<readonly [string, number]> {
  const counts = new Map<string, number>(STATS_CATEGORIES.map((category) => [category, 0]));
  if (byCategory) {
    for (const [category, count] of Object.entries(byCategory)) counts.set(category, count);
  } else {
    for (const entry of entries) {
      if (entry.category) counts.set(entry.category, (counts.get(entry.category) ?? 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) =>
    a[1] === b[1] ? (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0) : b[1] - a[1]
  );
}

/** `relativeDate` in `MemoryRowView`. */
export function memoryRelativeDate(
  ms: number | undefined,
  now: number = Date.now()
): string | null {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return null;
  const diff = Math.max(0, now - (ms > 1_000_000_000_000 ? ms : ms * 1000)) / 1000;
  if (diff < 60) return uiText("memory.relative.now");
  if (diff < 3600) return uiText("memory.relative.minutes", { value: Math.floor(diff / 60) });
  if (diff < 86_400) return uiText("memory.relative.hours", { value: Math.floor(diff / 3600) });
  return uiText("memory.relative.days", { value: Math.floor(diff / 86_400) });
}

/** Catalog labels of the runtime's known categories. */
const CATEGORY_LABEL_KEYS = {
  "project-structure": "memory.category.projectStructure",
  decision: "memory.category.decision",
  convention: "memory.category.convention",
  fact: "memory.category.fact",
  context: "memory.category.context",
  mistake: "memory.category.mistake",
  preference: "memory.category.preference"
} as const;

/**
 * "project-structure" → "Project Structure" (Swift `categoryLabel`): known
 * categories come from the catalog, others are title-cased as stored.
 */
export function categoryLabel(category: string): string {
  const key = CATEGORY_LABEL_KEYS[category as keyof typeof CATEGORY_LABEL_KEYS];
  if (key) return uiText(key);
  return category.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
