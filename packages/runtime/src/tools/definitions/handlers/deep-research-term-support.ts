/**
 * Which words of a research topic the run searched for and never found.
 *
 * The topic and focus are the assistant's paraphrase and can carry a guessed
 * or misspelled name. Page digests are written toward that paraphrase, so a
 * digest can state facts about a name no page contains, and a cross-check over
 * digests then counts those as corroborated. A word the run put into a search
 * query that no search result and no page read contains is a fact of the run,
 * whatever the language: an engine that knows a word returns results that
 * contain it, a word the pages only say in another language is rarely
 * searched in that form and found nowhere.
 */

import { isSearchableWord, segmentWords } from "../../../utils/text-segmentation.js";

function searchableWords(text: string): string[] {
  return segmentWords(text).filter(isSearchableWord);
}

/** Every searchable word the run's search results and pages contain, lower-cased. */
export class RunTermCorpus {
  private readonly words = new Set<string>();

  add(text: string | undefined): void {
    if (!text) return;
    for (const word of searchableWords(text.toLowerCase())) this.words.add(word);
  }

  addSearchResults(
    perQuery: ReadonlyArray<ReadonlyArray<{ title: string; snippet?: string }>>
  ): void {
    for (const results of perQuery) {
      for (const result of results) this.add(`${result.title} ${result.snippet ?? ""}`);
    }
  }

  /**
   * Words of `text` that one of `queries` searched for and none of the run's
   * results or pages contains, in their first spelling and order.
   */
  unseenWords(text: string, queries: readonly string[]): string[] {
    const searched = new Set(searchableWords(queries.join(" ").toLowerCase()));
    const seen = new Set<string>();
    const unseen: string[] = [];
    for (const word of searchableWords(text)) {
      const key = word.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      if (searched.has(key) && !this.words.has(key)) unseen.push(word);
    }
    return unseen;
  }
}

/** The words of `unseen` that `text` uses (case-insensitive), in `unseen`'s spelling. */
export function unseenWordsIn(text: string, unseen: readonly string[]): string[] {
  if (unseen.length === 0) return [];
  const used = new Set(searchableWords(text.toLowerCase()));
  return unseen.filter((word) => used.has(word.toLowerCase()));
}
