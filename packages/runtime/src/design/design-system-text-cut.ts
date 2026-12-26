/** Where a too-long `DESIGN.md` is cut, and which sections that leaves out. */

import { latinEquivalentCutIndex } from "../utils/text-segmentation.js";

const HEADING_LINE = /^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/;
const FENCE_LINE = /^[ \t]{0,3}(```|~~~)/;
const MAX_OMITTED_HEADINGS = 16; // @provenance cap

interface MarkdownHeading {
  offset: number;
  level: number;
  title: string;
}

/** ATX headings of a markdown file outside code fences, with their line offsets. */
function markdownHeadings(raw: string): MarkdownHeading[] {
  const headings: MarkdownHeading[] = [];
  let fence: string | null = null;
  let offset = 0;
  for (const line of raw.split("\n")) {
    const marker = FENCE_LINE.exec(line)?.[1];
    if (marker) fence = fence === null ? marker : fence === marker ? null : fence;
    else if (fence === null) {
      const match = HEADING_LINE.exec(line);
      if (match) headings.push({ offset, level: match[1]!.length, title: match[2]! });
    }
    offset += line.length + 1;
  }
  return headings;
}

/**
 * Where a too-long file is cut: at the last top-level heading before the
 * budget (a section is never shown half), unless that would drop more than
 * half the budget. The headings of everything not shown are listed so the
 * model knows what to read.
 */
export function cutDesignSystemText(
  raw: string,
  maxLatinChars: number
): { content: string; omittedSections: string[] } {
  const budgetCut = latinEquivalentCutIndex(raw, maxLatinChars);
  if (budgetCut >= raw.length) return { content: raw, omittedSections: [] };
  const headings = markdownHeadings(raw);
  const top = Math.min(...headings.map((heading) => heading.level), 6);
  const boundary = headings
    .filter((heading) => heading.level <= top + 1 && heading.offset <= budgetCut)
    .at(-1)?.offset;
  const cut = boundary !== undefined && boundary * 2 >= budgetCut ? boundary : budgetCut;
  const omitted = headings
    .filter((heading) => heading.level <= top + 1 && heading.offset >= cut)
    .map((heading) => heading.title);
  return {
    content: raw.slice(0, cut),
    omittedSections: omitted.slice(0, MAX_OMITTED_HEADINGS)
  };
}
