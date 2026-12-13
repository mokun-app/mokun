/**
 * Escape in the Design preview closes one layer at a time, innermost first:
 * the presenter view, Present, then the page's own layers (a select mode or
 * its selection, the panel's Comments or History view). Over the board a page
 * zoomed into is the layer outside those: its zoom ends next (back to the
 * board), then the variant board itself.
 * False means no layer was open — the key then belongs to the pane (leave the
 * expanded state, hide the preview).
 */

import type { DesignPresent } from "./use-design-present.js";
import type { DesignSelect } from "./use-design-select.js";
import type { DesignPagePanel } from "./use-design-page-panel.js";

export interface DesignPreviewLayers {
  present: Pick<DesignPresent, "presenting" | "stop" | "presenter" | "setPresenter">;
  board: { open: boolean; zoomed: boolean; close: () => void; leaveZoom: () => void };
  select: Pick<DesignSelect, "escape">;
  /** Only a Comments or History view on screen is a layer: the panel itself closes through the inspector toggle. */
  panel: Pick<DesignPagePanel, "leaveSideTab">;
}

export function closeInnermostLayer(layers: DesignPreviewLayers): boolean {
  if (layers.present.presenting) {
    // The presenter view is the innermost layer of a presentation.
    if (layers.present.presenter) layers.present.setPresenter(false);
    else layers.present.stop();
    return true;
  }
  if (layers.board.zoomed) {
    // The page's own layers come off first; the zoom is the one around them.
    if (!closePageLayer(layers)) layers.board.leaveZoom();
    return true;
  }
  if (layers.board.open) {
    layers.board.close();
    return true;
  }
  return closePageLayer(layers);
}

function closePageLayer(layers: DesignPreviewLayers): boolean {
  if (layers.select.escape()) return true;
  return layers.panel.leaveSideTab();
}

/**
 * Esc typed into the page, which the pane's own Escape never sees (the frame
 * keeps its keys): the layers first, then the expanded state.
 */
export function escapeFromFrame(
  layers: DesignPreviewLayers,
  expanded: boolean,
  leaveExpanded: () => void
): void {
  if (!closeInnermostLayer(layers) && expanded) leaveExpanded();
}

/** Escape closes the innermost layer; typed into the page it also leaves fill mode when no layer was open. */
export function previewEscape(
  layers: DesignPreviewLayers,
  expanded: boolean,
  leaveExpanded: () => void
): { consumeEscape: () => boolean; leaveFromFrame: () => void } {
  return {
    consumeEscape: () => closeInnermostLayer(layers),
    leaveFromFrame: () => escapeFromFrame(layers, expanded, leaveExpanded)
  };
}
