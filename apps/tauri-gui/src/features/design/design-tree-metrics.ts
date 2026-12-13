/**
 * Measures of the Design sidebar tree: folder → design → chat. Every inset is
 * derived from the folder row's columns so the three levels stay on one grid
 * (chevron, badge, name) and the indent guides run through the folder badge
 * and the cover thumbnail (Swift `DesignTreeMetrics`).
 */

import { controlSizes } from "../../ui/theme/tokens.js";

export const TREE = {
  folderRowHeight: controlSizes.row,
  designRowHeight: controlSizes.toolbarIcon + 8,
  chatRowHeight: controlSizes.treeRow,
  chevronColumn: 20,
  badgeSize: 22,
  rowPadding: 4,
  columnGap: 8,
  coverWidth: 28,
  coverHeight: 20,
  designPadding: 8,
  chatPadding: 8,
  /** Gap between rows of one block. */
  rowGap: 2
} as const;

/** Where a folder's badge sits, and the hairline through its centre. */
export const BADGE_X = TREE.rowPadding + TREE.chevronColumn;
export const FOLDER_GUIDE_X = BADGE_X + TREE.badgeSize / 2;
/** Design rows start right of the guide. */
export const DESIGN_INSET = BADGE_X + TREE.badgeSize + 2;

/** Where a design's name starts; the chats below it start their text there too. */
export function nameX(rowLeft: number, leading: number): number {
  return rowLeft + leading + TREE.coverWidth + TREE.columnGap;
}

/** The rows of one block: an unstyled list, one gap apart. */
export const LIST_STYLE = {
  listStyle: "none",
  margin: 0,
  padding: 0,
  display: "grid",
  // An auto track grows to a nowrap title's full width; a zero minimum lets rows ellipsize.
  gridTemplateColumns: "minmax(0, 1fr)",
  gap: TREE.rowGap
} as const;
