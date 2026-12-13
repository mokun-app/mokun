/**
 * Splits a string into plain and matched parts by the runtime's ranges
 * (UTF-16 code-unit offsets, which are JS string indices). A range that does
 * not fit the string (a stale answer for another text) is ignored, never cut
 * through a surrogate pair.
 */

import type { HighlightRange } from "./search-palette-model.js";

export interface TextPart {
  text: string;
  matched: boolean;
}

const isLowSurrogate = (code: number): boolean => code >= 0xdc00 && code <= 0xdfff;

export function highlightParts(
  text: string,
  ranges: readonly HighlightRange[] | undefined
): TextPart[] {
  if (!ranges || ranges.length === 0) return [{ text, matched: false }];
  const parts: TextPart[] = [];
  let at = 0;
  for (const [from, to] of ranges) {
    const fits =
      from >= at &&
      to > from &&
      to <= text.length &&
      !isLowSurrogate(text.charCodeAt(from)) &&
      !(to < text.length && isLowSurrogate(text.charCodeAt(to)));
    if (!fits) return [{ text, matched: false }];
    if (from > at) parts.push({ text: text.slice(at, from), matched: false });
    parts.push({ text: text.slice(from, to), matched: true });
    at = to;
  }
  if (at < text.length) parts.push({ text: text.slice(at), matched: false });
  return parts;
}
