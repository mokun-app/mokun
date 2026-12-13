/**
 * How many of a page's colour swatches the edit view draws: the grid shows
 * `rows` rows and, past them, ends in one cell that says how many more there
 * are (and opens them).
 */

/** Rows of swatches before the rest folds behind "+N". */
export const COLLAPSED_SWATCH_ROWS = 2;

export interface SwatchFold {
  /** Swatches drawn before the fold cell. */
  visible: number;
  /** True when the grid ends in a fold cell ("+N" folded, a chevron expanded). */
  folds: boolean;
  /** Swatches behind the "+N". */
  hidden: number;
}

/** Cells per row for a grid `width` wide of `cell`-wide cells `gap` apart (at least one). */
export function swatchesPerRow(width: number, cell: number, gap: number): number {
  return Math.max(1, Math.floor((width + gap) / (cell + gap)));
}

export function foldSwatches(total: number, perRow: number, expanded: boolean): SwatchFold {
  const limit = Math.max(1, perRow) * COLLAPSED_SWATCH_ROWS;
  if (total <= limit) return { visible: total, folds: false, hidden: 0 };
  if (expanded) return { visible: total, folds: true, hidden: 0 };
  return { visible: limit - 1, folds: true, hidden: total - (limit - 1) };
}
