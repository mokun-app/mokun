/**
 * The Design tab's one docked page panel (Swift `DesignPagePanelModel.swift`): three fixed tabs —
 * Change (the picked element's fields, else the page), Comments and History. This file holds the
 * pure parts: which tab shows, whether the panel is open by default, and the layout rules (width,
 * narrow overlay, fill mode). The openers live in `app/use-design-page-panel.tsx`, the view in
 * `features/design/DesignPagePanel.tsx`.
 */

import { SHELL_METRICS, type SidebarMode } from "./derived/shell-layout.js";
import { readJson, writeJson, type StorageLike } from "./storage.js";

/** The panel's tabs, in the order shown. Change follows the pick: the element's fields, else the page. */
export const DESIGN_PAGE_TABS = ["change", "comments", "history"] as const;

export type DesignPageTab = (typeof DESIGN_PAGE_TABS)[number];

export interface PagePanelState {
  /** The open design; null before one is shown. */
  designId: string | null;
  /** The tab shown last in the open design; a design always opens on Change. */
  tab: DesignPageTab;
}

/** What the user chose per design in this app session (open or closed); a design without a choice follows the default. */
export type PagePanelChoices = Readonly<Record<string, boolean>>;

export interface PagePanelPrefs {
  /** The dragged width; null: the standard one. */
  width: number | null;
}

const WIDTH_KEY = "mokun.designPagePanelWidth";

/** The stored width; anything malformed means the standard one. */
export function readPagePanelPrefs(storage: StorageLike | null): PagePanelPrefs {
  const width = readJson<unknown>(storage, WIDTH_KEY);
  return {
    width: typeof width === "number" && Number.isFinite(width) && width > 0 ? width : null
  };
}

/** Written on drag end only; null (double-click reset) forgets the width. */
export function writePagePanelWidth(storage: StorageLike | null, width: number | null): void {
  if (width === null) storage?.removeItem(WIDTH_KEY);
  else writeJson(storage, WIDTH_KEY, Math.round(width));
}

export function pagePanelInitial(): PagePanelState {
  return { designId: null, tab: "change" };
}

/** A design is opened (or none): it starts on Change. */
export function pagePanelDesignShown(state: PagePanelState, id: string | null): PagePanelState {
  return state.designId === id ? state : { designId: id, tab: "change" };
}

export function pagePanelChoiceSet(
  choices: PagePanelChoices,
  designId: string,
  open: boolean
): PagePanelChoices {
  return choices[designId] === open ? choices : { ...choices, [designId]: open };
}

/** What the user chose for this design, else whether the page keeps its standard width beside the panel. */
export function pagePanelOpen(
  choice: boolean | undefined,
  input: { rowWidth: number | null; panelWidth: number; hasPage: boolean }
): boolean {
  if (choice !== undefined) return choice;
  const { rowWidth, panelWidth, hasPage } = input;
  return hasPage && rowWidth !== null && rowWidth - panelWidth >= SHELL_METRICS.canvasDefaultWidth;
}

/**
 * Widths and the rules that decide whether the panel is seen, docked or over the page.
 * @provenance design
 */
export const DESIGN_PAGE_PANEL_WIDTH = { minimum: 260, standard: 300, maximum: 440 } as const;

/**
 * The page keeps at least this much beside a docked panel; below it the panel lies over the page.
 * @provenance design
 */
const MINIMUM_PAGE_WIDTH = 360;

/**
 * What an overlaid panel leaves of the page's left edge.
 * @provenance design
 */
const OVERLAY_EDGE_GAP = 48;

export type PagePanelPresentation = "docked" | "overlay";

const clampWidth = (width: number): number =>
  Math.min(DESIGN_PAGE_PANEL_WIDTH.maximum, Math.max(DESIGN_PAGE_PANEL_WIDTH.minimum, width));

/** Fill mode (the preview takes the window) collapses the panel; it returns when fill mode ends. */
export function pagePanelShown(open: boolean, previewFills: boolean): boolean {
  return open && !previewFills;
}

/** Fill mode also takes the left design tree away, whatever the sidebar mode says. */
export function designSidebarMode(mode: SidebarMode, previewFills: boolean): SidebarMode {
  return previewFills ? "hidden" : mode;
}

/** `rowWidth`: the preview area beside the bar (the page, a slide strip, the panel); null: not measured yet. */
export function pagePanelPresentation(
  rowWidth: number | null,
  panelWidth: number
): PagePanelPresentation {
  // Before the row is measured nothing is decided: docked, so the first frame does not jump.
  if (rowWidth === null || rowWidth <= 0) return "docked";
  return rowWidth - panelWidth >= MINIMUM_PAGE_WIDTH ? "docked" : "overlay";
}

/** The stored width, kept inside its range and, over the page, inside the row. */
export function pagePanelWidth(stored: number | null, rowWidth: number | null): number {
  const width = clampWidth(stored ?? DESIGN_PAGE_PANEL_WIDTH.standard);
  if (pagePanelPresentation(rowWidth, width) !== "overlay" || rowWidth === null) return width;
  return Math.max(DESIGN_PAGE_PANEL_WIDTH.minimum, Math.min(width, rowWidth - OVERLAY_EDGE_GAP));
}

/** Widest the drag may make the panel while the page keeps its minimum. */
export function pagePanelDragMaximum(rowWidth: number | null): number {
  if (rowWidth === null || rowWidth <= 0) return DESIGN_PAGE_PANEL_WIDTH.maximum;
  return clampWidth(rowWidth - MINIMUM_PAGE_WIDTH);
}
