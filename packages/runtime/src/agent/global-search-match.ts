/** Lexical match scoring shared by the global search groups. */

import { foldForMatch, foldForMatchWithMap, segmentWords } from "../utils/text-segmentation.js";

/** Field weights: the name says most, context fields less. */
export const WEIGHT = {
  name: 1,
  path: 0.8,
  chatTitle: 0.6,
  summary: 0.5,
  projectName: 0.5
} as const;

/**
 * How well `field` matches `query` (0 = not at all): whole field, prefix,
 * word prefix, substring, then every query word somewhere in the field.
 * Words come from ICU segmentation, so unspaced scripts match word by word.
 */
export function globalMatchScore(query: string, field: string | undefined): number {
  const needle = foldForMatch(query).trim();
  if (!needle || !field) return 0;
  const haystack = foldForMatch(field);
  if (haystack === needle) return 1;
  if (haystack.startsWith(needle)) return 0.9;
  if (haystack.includes(needle)) {
    return segmentWords(haystack).some((word) => word.startsWith(needle)) ? 0.8 : 0.65;
  }
  const terms = segmentWords(needle);
  if (terms.length > 1 && terms.every((term) => haystack.includes(term))) return 0.5;
  return 0;
}

export function bestScore(
  query: string,
  fields: ReadonlyArray<[string | undefined, number]>
): number {
  let best = 0;
  for (const [field, weight] of fields)
    best = Math.max(best, globalMatchScore(query, field) * weight);
  return best;
}

/** UTF-16 `[start, end)` spans of a raw field. */
export type MatchRange = [number, number];

function occurrences(haystack: string, needle: string, into: Array<[number, number]>): void {
  for (
    let at = haystack.indexOf(needle);
    at !== -1;
    at = haystack.indexOf(needle, at + needle.length)
  ) {
    into.push([at, at + needle.length]);
  }
}

/**
 * The spans of `field` that match `query`, as raw UTF-16 offsets a client can
 * slice with: the whole query wherever it occurs, else each query word.
 * Matching runs on the folded text (accents, case, ß → ss), then maps back to
 * whole graphemes of the raw text, so a span never splits a character that
 * folding stretched. Sorted, merged, empty when nothing matches.
 */
export function globalMatchRanges(query: string, field: string | undefined): MatchRange[] {
  const needle = foldForMatch(query).trim();
  if (!needle || !field) return [];
  const { folded, rawAt } = foldForMatchWithMap(field);
  let spans: Array<[number, number]> = [];
  occurrences(folded, needle, spans);
  if (spans.length === 0) {
    for (const term of new Set(segmentWords(needle))) occurrences(folded, term, spans);
  }
  spans = spans.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const ranges: MatchRange[] = [];
  for (const [foldedStart, foldedEnd] of spans) {
    const start = rawAt[foldedStart] ?? field.length;
    // A match that ends inside a stretched grapheme (the first "s" of ß) takes it whole.
    let end = foldedEnd;
    while (end < folded.length && rawAt[end] === rawAt[end - 1]) end += 1;
    const rawEnd = rawAt[end] ?? field.length;
    const last = ranges[ranges.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], rawEnd);
    else if (rawEnd > start) ranges.push([start, rawEnd]);
  }
  return ranges;
}
