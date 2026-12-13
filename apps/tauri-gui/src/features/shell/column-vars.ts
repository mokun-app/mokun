/**
 * The CSS custom properties that carry shell column widths. The owner of a
 * column (`MainShell`, `CompanionSplit`) declares its variable on an element
 * marked `data-resize-scope`; a drag moves the column by rewriting that one
 * variable per frame, so React state is written once, when the drag settles.
 */

export const SIDEBAR_WIDTH_VAR = "--cx-sidebar-w";
export const INSPECTOR_WIDTH_VAR = "--cx-inspector-w";
export const COMPANION_WIDTH_VAR = "--cx-companion-w";
export const PAGE_PANEL_WIDTH_VAR = "--cx-page-panel-w";

export const RESIZE_SCOPE_ATTRIBUTE = "data-resize-scope";

export function pxValue(width: number): string {
  return `${width}px`;
}
