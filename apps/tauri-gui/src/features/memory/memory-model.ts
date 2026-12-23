/**
 * Memory domain model behind `MemoryView` (Swift `MemoryView.swift` /
 * `MemoryViewRows.swift` helpers): the wire record reader, category colors and
 * glyphs, the filter chips' counts, the date sections and what a row says about
 * its record. Pure — no React.
 */

import { knowledgeRelativeTime } from "../../domain/knowledge-index-presentation.js";
import { projectColorHex } from "../../domain/project-appearance.js";
import { paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { groupByDate, type SessionDateGroupId } from "../sessions/session-date-groups.js";

export interface MemoryEntry {
  id: string;
  topic: string;
  content: string;
  tags: string[];
  confidence?: number;
  category?: string;
  createdAt?: number;
  /** The text repeats something Mokun read (a web page, a document), not something it was told. */
  fromOutsideContent?: boolean;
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
  /** At most `limit` rows (one page without it): newest first, or a search's best matches first. */
  list: (
    search: string,
    limit?: number
  ) => Promise<{
    memories: MemoryEntry[];
    /** What the store holds for the project, not how many rows came back. */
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

/** Rows the first read returns and "Show more" adds, as on the Mac. @provenance contract */
export const MEMORY_PAGE_SIZE = 200;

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
    ...(typeof record.createdAt === "number" ? { createdAt: record.createdAt } : {}),
    ...(record.fromOutsideContent === true ? { fromOutsideContent: true } : {})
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

const CATEGORY_GLYPHS: Record<string, string> = {
  decision: "check-circle",
  convention: "list-bullets",
  "project-structure": "folder",
  fact: "bookmark-simple",
  context: "calendar",
  mistake: "warning",
  preference: "heart"
};

/** Phosphor id of a category's mark on its filter chip and rows (Swift `MemoryCategoryGlyph`). */
export function memoryCategoryGlyph(category: string): string {
  return CATEGORY_GLYPHS[category] ?? "tag";
}

/** Runtime `getMemoryStats.byCategory`: the store's counts, not just the loaded rows. */
export function readMemoryByCategory(value: unknown): Record<string, number> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const counts: Record<string, number> = {};
  for (const [key, count] of Object.entries(value)) {
    if (typeof count === "number" && Number.isFinite(count)) counts[key] = count;
  }
  return Object.keys(counts).length > 0 ? counts : null;
}

/**
 * The categories that hold memories, in the fixed order of `MEMORY_CATEGORIES` (unknown ids last), so a
 * chip keeps its place when a count changes. The selected one stays at zero: its chip can be undone.
 */
export function memoryCategoryCounts(
  entries: readonly MemoryEntry[],
  byCategory: Record<string, number> | null = null,
  selected: string | null = null
): Array<readonly [string, number]> {
  const counts = new Map<string, number>(byCategory ? Object.entries(byCategory) : []);
  if (!byCategory) {
    for (const { category } of entries) {
      if (category) counts.set(category, (counts.get(category) ?? 0) + 1);
    }
  }
  if (selected && !counts.has(selected)) counts.set(selected, 0);
  const rank = (category: string): number => {
    const index = (MEMORY_CATEGORIES as readonly string[]).indexOf(category);
    return index < 0 ? MEMORY_CATEGORIES.length : index;
  };
  return [...counts.entries()]
    .filter(([category, count]) => count > 0 || category === selected)
    .sort(([a], [b]) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
}

/** Whether a read left rows out: it filled its limit and the store holds more than that. */
export function memoryRowsLeftOut(rows: number, limit: number, stored: number): boolean {
  return rows >= limit && limit < stored;
}

/** One card of the list (Swift `MemorySection`); `group` null holds a search's matches. */
export interface MemorySection {
  group: SessionDateGroupId | null;
  entries: MemoryEntry[];
}

/** Date groups, or one undated section for a search: it ranks, and dates would tear its order apart. */
export function memorySections(
  entries: readonly MemoryEntry[],
  ranked: boolean,
  now: Date = new Date()
): MemorySection[] {
  if (entries.length === 0) return [];
  if (ranked) return [{ group: null, entries: [...entries] }];
  return groupByDate(entries, now, (entry) => ({ at: entry.createdAt ?? 0 })).map(
    ({ id, items }) => ({ group: id, entries: items })
  );
}

type Confidence = "high" | "medium" | "low";

const CONFIDENCE_KEYS = {
  high: "memory.row.confidenceHigh",
  medium: "memory.row.confidenceMedium",
  low: "memory.row.confidenceLow"
} as const;

function confidenceOf(value: number): Confidence {
  return value >= 0.9 ? "high" : value >= 0.6 ? "medium" : "low";
}

/** A memory Mokun merged from several others. */
export function isMemorySummary(entry: MemoryEntry): boolean {
  return entry.topic.endsWith("-summary") || entry.tags.includes("compacted");
}

/**
 * The line under a closed row's title: only what sets this memory apart, null for an ordinary one. What
 * Mokun picks up by itself is saved at medium confidence, so that level is ordinary too.
 */
export function memoryRowNote(entry: MemoryEntry): string | null {
  if (isMemorySummary(entry)) return uiText("memory.row.summary");
  if (entry.confidence === undefined || confidenceOf(entry.confidence) !== "low") return null;
  return uiText(CONFIDENCE_KEYS.low);
}

/** The opened row's facts: age, confidence, tags. */
export function memoryRowMeta(entry: MemoryEntry, now: number = Date.now()): string {
  return [
    entry.createdAt
      ? uiText("memory.row.saved", { when: knowledgeRelativeTime(entry.createdAt, now) })
      : "",
    entry.confidence === undefined ? "" : uiText(CONFIDENCE_KEYS[confidenceOf(entry.confidence)]),
    entry.tags.map((tag) => `#${tag}`).join(" ")
  ]
    .filter((part) => part.length > 0)
    .join(" · ");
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

const CATEGORY_PLURAL_KEYS = {
  decision: "memory.categories.decision",
  convention: "memory.categories.convention",
  fact: "memory.categories.fact",
  preference: "memory.categories.preference",
  mistake: "memory.categories.mistake"
} as const;

/** What a filter chip calls a category: it names many memories, a row's category names one. */
export function categoryPluralLabel(category: string): string {
  const key = CATEGORY_PLURAL_KEYS[category as keyof typeof CATEGORY_PLURAL_KEYS];
  return key ? uiText(key) : categoryLabel(category);
}
