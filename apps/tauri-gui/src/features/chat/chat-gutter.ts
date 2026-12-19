/**
 * Shared chat gutter metrics (Swift `ChatGutter` / `TurnActivityMetrics`).
 * Keep transcript chrome rows on one horizontal rhythm.
 */

export const chatGutter = {
  rowHorizontal: 20,
  iconColumn: 12,
  headerPaddingH: 6,
  detailIndent: 18,
  expandedContentLeading: 20
} as const;

/**
 * Space between a group's hairline and its beats; a beat's dot sits on the hairline.
 * @provenance design
 */
export const RAIL_PAD = 8;

/** The disclosure gutter left of every rail glyph: the chevron's cell, empty on rows that do not open. */
const disclosureWidth = 12;

export const turnActivityMetrics = {
  iconSize: 14,
  columnWidth: 22,
  iconTextGap: 10,
  rowSpacing: 11,
  groupSpacing: 14,
  rowMinHeight: 22,
  /** Between the beats of an open group: a step more than between rows, so each beat reads as one. */
  beatSpacing: 16,
  disclosureWidth,
  /** Where a row's text and bodies start: past the gutter, the glyph column and the gap. */
  contentLeading: disclosureWidth + 22 + 10
} as const;

/** Swift `thinkingPreviewText` — strip fences, collapse whitespace, cap length. */
export function thinkingPreviewText(text: string, limit = 92): string {
  const stripped = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!stripped) return "";
  if (stripped.length <= limit) return stripped;
  return `${stripped.slice(0, limit).trimEnd()}…`;
}
