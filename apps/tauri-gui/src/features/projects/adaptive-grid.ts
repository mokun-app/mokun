/**
 * SwiftUI `GridItem(.adaptive(minimum:maximum:), spacing:)` column rule.
 * SwiftUI packs as many `minimum`-wide columns as fit, then widens each up to
 * `maximum`; leftover space centres the grid. CSS `auto-fill` counts with the
 * maximum instead, so it packs a different number of columns (the old
 * 3-up Projects grid vs Swift's 2 × 320 in 34-projects.png).
 */

export interface AdaptiveGrid {
  count: number;
  columnWidth: number;
  /** Rendered grid width (columns + gaps); centre it in the container. */
  totalWidth: number;
}

export function adaptiveGridColumns(
  width: number,
  minimum: number,
  maximum: number,
  spacing: number
): AdaptiveGrid {
  const count = Math.max(1, Math.floor((Math.max(0, width) + spacing) / (minimum + spacing)));
  const fitted = (width - spacing * (count - 1)) / count;
  const columnWidth = Math.max(0, Math.min(maximum, fitted));
  return { count, columnWidth, totalWidth: columnWidth * count + spacing * (count - 1) };
}
