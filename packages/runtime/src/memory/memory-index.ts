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

/** Rows read to build an index; a workspace beyond it indexes its newest ones. */
export const MAX_INDEXED_MEMORIES = 2_000; // @provenance cap

/** Tokens a topic costs beyond its own text: the separator to its neighbour. */
const TOPIC_SEPARATOR_TOKENS = 2; // @provenance derived

const INDEX_HEADER = [
  "## Project Knowledge index",
  "Every note stored for this project, by topic. A request shows only some notes in full; any other can be looked up by its topic."
];

const DELTA_HEADER = [
  "## Project Knowledge index, changed",
  "A line starting with + lists notes stored since the index was written, a line starting with - notes that were deleted or replaced."
];

export interface MemoryIndexEntry {
  category: string;
  topic: string;
}

export interface MemoryIndex {
  /** The whole index as one notice; undefined when it lists nothing. */
  text: string | undefined;
  /** What the index lists, by `category` + topic. */
  entries: ReadonlyMap<string, MemoryIndexEntry>;
  /** Every stored topic, listed or over the budget: a topic missing here is gone from the store. */
  stored: ReadonlySet<string>;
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
 * The index of `records` within `maxTokens`. Over budget, what a person wrote
 * stays first, then the more confident and the newer memories; the rest is
 * counted, not listed.
 */
export function buildMemoryIndex(records: readonly MemoryRecord[], maxTokens: number): MemoryIndex {
  const ranked = [...records].sort(
    (a, b) =>
      Number(isHumanAuthored(b.source)) - Number(isHumanAuthored(a.source)) ||
      b.confidence - a.confidence ||
      b.createdAt - a.createdAt ||
      (a.id < b.id ? -1 : 1)
  );
  const entries = new Map<string, MemoryIndexEntry>();
  let tokens = countTokens(INDEX_HEADER.join("\n"));
  const stored = new Set<string>();
  for (const record of ranked) {
    const entry = { category: record.category, topic: topicLabel(record.topic) };
    const key = entryKey(entry);
    if (!entry.topic || stored.has(key)) continue;
    stored.add(key);
    const cost = countTokens(entry.topic) + TOPIC_SEPARATOR_TOKENS;
    if (tokens + cost > maxTokens) continue;
    tokens += cost;
    entries.set(key, entry);
  }
  if (entries.size === 0) return { text: undefined, entries, stored };
  const unlisted = stored.size - entries.size;
  const lines = [...INDEX_HEADER, ...categoryLines(entries.values())];
  if (unlisted > 0) lines.push(`(${unlisted} more are stored and not listed.)`);
  return { text: lines.join("\n"), entries, stored };
}

/**
 * What a conversation that holds the index as `announced` has to be told to
 * hold `current`: the topics it lists that are new to the conversation, and the
 * announced ones the store has lost. A topic that only fell out of the listing
 * (the budget cut it) is still stored and is not named. Undefined when nothing
 * changed; otherwise the notice and what the conversation holds after it.
 */
export function renderMemoryIndexDelta(
  announced: ReadonlyMap<string, MemoryIndexEntry>,
  current: MemoryIndex
): { text: string; entries: ReadonlyMap<string, MemoryIndexEntry> } | undefined {
  const added = [...current.entries].filter(([key]) => !announced.has(key));
  const gone = [...announced].filter(([key]) => !current.stored.has(key));
  if (added.length === 0 && gone.length === 0) return undefined;
  const entries = new Map(announced);
  for (const [key] of gone) entries.delete(key);
  for (const [key, entry] of added) entries.set(key, entry);
  const text = [
    ...DELTA_HEADER,
    ...categoryLines(
      added.map(([, entry]) => entry),
      "+ "
    ),
    ...categoryLines(
      gone.map(([, entry]) => entry),
      "- "
    )
  ].join("\n");
  return { text, entries };
}
