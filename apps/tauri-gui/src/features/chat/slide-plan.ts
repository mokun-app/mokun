import { splitTextMorph, textMorphTokens } from "./text-morph.js";

/** A run of text with the colour the caller wants it in (the default ink when absent). */
export interface SlideSegment {
  text: string;
  color?: string;
}

export interface SlideToken {
  text: string;
  color?: string;
}

/** The tokens of the segments' joined text; a token takes the colour of the segment it starts in. */
export function slideTokens(segments: readonly SlideSegment[]): SlideToken[] {
  const text = segments.map((segment) => segment.text).join("");
  const bounds: { end: number; color?: string }[] = [];
  let end = 0;
  for (const segment of segments) {
    end += segment.text.length;
    bounds.push(segment.color === undefined ? { end } : { end, color: segment.color });
  }
  const tokens: SlideToken[] = [];
  let offset = 0;
  for (const part of textMorphTokens(text)) {
    const color = bounds.find((bound) => offset < bound.end)?.color;
    tokens.push(color === undefined ? { text: part } : { text: part, color });
    offset += part.length;
  }
  return tokens;
}

/** How many tokens stay at the start and at the end when `previous` becomes `next`. */
export function slideKeep(
  previous: readonly string[],
  next: readonly string[],
  keep: boolean
): { head: number; tail: number } {
  const split = splitTextMorph(previous.join(""), next.join(""), keep);
  return {
    head: textMorphTokens(split.prefix).length,
    tail: textMorphTokens(split.suffix).length
  };
}
