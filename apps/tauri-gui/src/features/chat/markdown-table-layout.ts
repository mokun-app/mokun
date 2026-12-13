/**
 * Column planning for transcript tables — Swift `TableBlock`
 * (`MarkdownTableBlock.swift`): path-like columns render monospaced; natural
 * widths come from the longest sample.
 *
 * Track sizing follows what SwiftUI actually paints, not the proportional
 * intent in `resolvedColumnWidths`: every non-scrolling cell carries a
 * `.frame(maxWidth: .infinity)` and the `.layoutPriority` sits under further
 * modifiers, so the HStack splits the row EQUALLY (Swift 33/48/49: a 4-column
 * table in the 840 pt column paints 210 pt tracks, and does not scroll even
 * though its clamped natural total is 867 pt). Each track is therefore
 * `minmax(floor, 1fr)`: equal shares, floored at what the content needs — a
 * path column its measured mono width (without the 220 pt natural clamp),
 * a prose column Swift's 128 pt minimum. The table scrolls horizontally only
 * when those floors exceed the container.
 */

export interface TableColumnPlan {
  /** Natural width per column (px). */
  widths: number[];
  /** Column renders as a monospaced path column. */
  path: boolean[];
  /** Sum of track floors — the horizontal-scroll threshold. */
  naturalTotal: number;
  /** `grid-template-columns` for every row. */
  template: string;
}

const INLINE_MARKDOWN_RE = /\*\*|__|\*|_|`|\[|\]|\(|\)/g;
const PATH_SEGMENT_RE = /^[A-Za-z0-9_-]+$/;

/** Swift `TableBlock.stripInlineMarkdown`. */
export function stripInlineMarkdown(text: string): string {
  return text.replace(INLINE_MARKDOWN_RE, "").trim();
}

/** Swift `TableBlock.isPathLike`. */
export function isPathLike(text: string): boolean {
  if (text.length === 0) return false;
  if (text.includes("/") || text.includes("\\")) return true;
  if (text.includes(" ")) return false;
  const length = [...text].length;
  if (length < 4 || length > 96) return false;
  const parts = text.split(".");
  if (parts.length < 2) return false;
  const ext = parts[parts.length - 1] ?? "";
  if (ext.length === 0 || ext.length > 8) return false;
  // Swift's allowed set excludes "." — a multi-dot name (`a.b.c`) is prose.
  const name = parts.slice(0, -1).join(".");
  return PATH_SEGMENT_RE.test(name) && PATH_SEGMENT_RE.test(ext);
}

/** Swift `TableBlock.pathColumns` + `naturalColumnWidths`. */
export function planTableColumns(
  headers: readonly string[],
  rows: ReadonlyArray<readonly string[]>,
  chatFontSize: number
): TableColumnPlan {
  const colCount = Math.max(headers.length, ...rows.map((row) => row.length), 0);
  const widths: number[] = [];
  const floors: number[] = [];
  const path: boolean[] = [];
  for (let column = 0; column < colCount; column += 1) {
    const samples = [headers[column] ?? "", ...rows.map((row) => row[column] ?? "")].map(
      stripInlineMarkdown
    );
    const filled = samples.filter((sample) => sample.length > 0);
    const pathHits = filled.filter(isPathLike).length;
    const isPath = filled.length > 0 && pathHits * 2 >= filled.length;
    const longest = Math.max(0, ...samples.map((sample) => [...sample].length));
    const pathMeasured = longest * Math.max(7.2, chatFontSize * 0.54) + 28;
    const width = isPath
      ? clamp(pathMeasured, 220, 560)
      : clamp(longest * Math.max(6.8, chatFontSize * 0.48) + 34, 128, 420);
    widths.push(round2(width));
    floors.push(round2(isPath ? Math.min(560, pathMeasured) : 128));
    path.push(isPath);
  }
  const naturalTotal = round2(floors.reduce((sum, floor) => sum + floor, 0));
  const template = floors.map((floor) => `minmax(${floor}px, 1fr)`).join(" ");
  return { widths, path, naturalTotal, template };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
