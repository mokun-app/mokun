/**
 * Per-submit memory gate.
 *
 * Language-neutral by construction: no word lists, no length heuristics. A
 * trivial-turn classifier (an English smalltalk list + a length floor) would
 * strip tools from "ok" after a non-EN/DE question and skip memory for every
 * short CJK request. Relevance is the retrieval plane's job
 * (lexical + semantic floors), so every non-empty request may retrieve; an
 * unrelated greeting simply finds nothing.
 */

/** Hybrid memory retrieval runs for every non-empty request. */
export function shouldInjectMemoryForQuery(query: string): boolean {
  return query.trim().length > 0;
}
