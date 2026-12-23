/**
 * Memory artifacts — compaction logic.
 *
 * Folds TRUE COPIES: records of one category and provenance whose topic and
 * content are the same text apart from case, spacing and closing punctuation.
 * The strongest one stays and the others are retired as tombstones.
 *
 * Records that merely share most of their words stay. Lexical similarity
 * cannot tell two phrasings of a fact from two facts that differ in one word
 * (two hosts, two test suites), so it never removes anything. A record a
 * person wrote is never retired.
 */

import type { MemoryCategory, MemoryRecord } from "./types.js";
import { type MemoryStore } from "./memory-store.js";
import { isHumanAuthored } from "./memory-write-pipeline.js";
import { trimTrailing } from "../utils/char-trim.js";
import { CooperativeSlice, STEPS_PER_CLOCK_READ } from "../utils/cooperative-slice.js";

export class MemoryCompactor {
  constructor(private readonly store: MemoryStore) {}

  /** Fold the true copies among one workspace's live memories. */
  async compactWorkspace(workspaceHash: string): Promise<{
    mergedCount: number;
    categoriesProcessed: MemoryCategory[];
  }> {
    const slice = new CooperativeSlice();
    const categoriesProcessed = new Set<MemoryCategory>();
    let mergedCount = 0;

    for (const [leader, ...copies] of await groupCopies(
      this.store.getAllForWorkspace(workspaceHash),
      slice
    )) {
      const retirable = copies.filter((copy) => !isHumanAuthored(copy.source));
      let retired = 0;
      for (const copy of retirable) {
        if (this.store.retireCopy(copy.id, leader!.id)) retired++;
      }
      if (retired === 0) continue;
      this.store.touchValidation(leader!.id);
      mergedCount += retired;
      categoriesProcessed.add(leader!.category);
      // A retirement is a handful of SQLite writes, far dearer than a key.
      if (slice.expired(STEPS_PER_CLOCK_READ)) await slice.yield();
    }

    return { mergedCount, categoriesProcessed: [...categoriesProcessed] };
  }
}

/** Records grouped by {@link factKey}, each group's leader first: a person's, then the strongest. */
async function groupCopies(
  memories: MemoryRecord[],
  slice: CooperativeSlice
): Promise<MemoryRecord[][]> {
  const sorted = [...memories].sort(
    (a, b) =>
      Number(isHumanAuthored(b.source)) - Number(isHumanAuthored(a.source)) ||
      b.confidence - a.confidence ||
      b.createdAt - a.createdAt
  );
  const groups = new Map<string, MemoryRecord[]>();
  for (const memory of sorted) {
    const key = factKey(memory);
    const group = groups.get(key);
    if (group) group.push(memory);
    else groups.set(key, [memory]);
    if (slice.expired()) await slice.yield();
  }
  return [...groups.values()];
}

const CLOSING_PUNCTUATION = /\p{Terminal_Punctuation}/u;

/**
 * The text as its sequence of space-separated words. Signs and symbols stay
 * part of their word: `> 5` and `< 5` are different facts.
 */
function comparableText(text: string): string {
  const words = text.normalize("NFC").toLowerCase().trim().split(/\s+/);
  return trimTrailing(words.join(" "), (unit) => CLOSING_PUNCTUATION.test(unit));
}

/** Equal for two records exactly when one is a true copy of the other. */
function factKey(memory: MemoryRecord): string {
  return JSON.stringify([
    memory.category,
    // A copy built from outside content is never folded with one that is not.
    memory.fromOutsideContent === true,
    comparableText(memory.topic),
    comparableText(memory.content)
  ]);
}

/** Whether two records state the same fact in the same words (the compactor's own test). */
export function sameFactText(a: MemoryRecord, b: MemoryRecord): boolean {
  return factKey(a) === factKey(b);
}
