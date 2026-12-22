/**
 * The topic index of a workspace's memories: what is stored beyond the notes a
 * request shows in full, so the model can ask for a note it has not been shown.
 *
 * The index is a derived block in history: written once, then kept current by
 * a delta that names only what was added or is gone. Its order depends on the
 * stored topics alone, never on the request, so an unchanged store renders the
 * same bytes on every submit.
 */

import { neutralizeControlMarkers } from "../agent/provenance/control-marker-neutralizer.js";
import { countTokens } from "../utils/tokenizer.js";
import { isHumanAuthored } from "./memory-write-pipeline.js";
import type { MemoryRecord } from "./types.js";

/**
 * Share of the injection's token budget the index may take. At the default
 * budget of 2,000 tokens that is 500, about 80 topics of the three to six
 * words a save is asked to title a memory with.
 * @provenance design
 */
export const MEMORY_INDEX_BUDGET_SHARE = 0.25;

/** Rows read to build an index; a workspace beyond it lists its strongest ones. */
export const MAX_INDEXED_MEMORIES = 2_000; // @provenance cap

/** Tokens a topic costs beyond its own text: the separator to its neighbour. */
const TOPIC_SEPARATOR_TOKENS = 2; // @provenance derived

const INDEX_HEADER = [
  "## Project Knowledge index",
  "Every note stored for this project, by topic. A request shows only some notes in full; any other can be looked up by its topic."
];

const DELTA_HEADER = [
  "## Project Knowledge index, changed",
  "A line starting with + lists notes stored since the index was written, a line starting with - notes that are gone."
];

export interface MemoryIndexEntry {
  category: string;
  topic: string;
}

export interface MemoryIndex {
  /** The whole index as one notice. */
  text: string;
  /** What the index lists, by `category` + topic. */
  entries: ReadonlyMap<string, MemoryIndexEntry>;
}

function entryKey(entry: MemoryIndexEntry): string {
  return `${entry.category}\n${entry.topic}`;
}

function topicLabel(topic: string): string {
  return neutralizeControlMarkers(topic).replace(/\s+/g, " ").trim();
}

/** One line per category, categories and topics in code-point order. */
function categoryLines(entries: Iterable<MemoryIndexEntry>, prefix = ""): string[] {
  const byCategory = new Map<string, string[]>();
  for (const entry of entries) {
    const topics = byCategory.get(entry.category) ?? [];
    topics.push(entry.topic);
    byCategory.set(entry.category, topics);
  }
  return [...byCategory.keys()]
    .sort()
    .map((category) => `${prefix}${category}: ${byCategory.get(category)!.sort().join(" · ")}`);
}

/**
 * The index of `records` within `maxTokens`, or undefined when there is
 * nothing to list. Over budget, what a person wrote stays first, then the more
 * confident and the newer memories; the rest is counted, not listed.
 */
export function buildMemoryIndex(
  records: readonly MemoryRecord[],
  maxTokens: number
): MemoryIndex | undefined {
  const ranked = [...records].sort(
    (a, b) =>
      Number(isHumanAuthored(b.source)) - Number(isHumanAuthored(a.source)) ||
      b.confidence - a.confidence ||
      b.createdAt - a.createdAt ||
      (a.id < b.id ? -1 : 1)
  );
  const entries = new Map<string, MemoryIndexEntry>();
  let tokens = countTokens(INDEX_HEADER.join("\n"));
  let distinct = 0;
  const seen = new Set<string>();
  for (const record of ranked) {
    const entry = { category: record.category, topic: topicLabel(record.topic) };
    const key = entryKey(entry);
    if (!entry.topic || seen.has(key)) continue;
    seen.add(key);
    distinct++;
    const cost = countTokens(entry.topic) + TOPIC_SEPARATOR_TOKENS;
    if (tokens + cost > maxTokens) continue;
    tokens += cost;
    entries.set(key, entry);
  }
  if (entries.size === 0) return undefined;
  const unlisted = distinct - entries.size;
  const lines = [...INDEX_HEADER, ...categoryLines(entries.values())];
  if (unlisted > 0) lines.push(`(${unlisted} more are stored and not listed.)`);
  return { text: lines.join("\n"), entries };
}

/** What changed between the index as announced and `current`, or undefined when nothing did. */
export function renderMemoryIndexDelta(
  announced: ReadonlyMap<string, MemoryIndexEntry>,
  current: ReadonlyMap<string, MemoryIndexEntry>
): string | undefined {
  const added = [...current].filter(([key]) => !announced.has(key)).map(([, entry]) => entry);
  const gone = [...announced].filter(([key]) => !current.has(key)).map(([, entry]) => entry);
  if (added.length === 0 && gone.length === 0) return undefined;
  return [...DELTA_HEADER, ...categoryLines(added, "+ "), ...categoryLines(gone, "- ")].join("\n");
}
