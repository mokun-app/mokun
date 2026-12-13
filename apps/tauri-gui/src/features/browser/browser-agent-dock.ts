/**
 * Where the agent dock sits over the page: at the bottom (above an open
 * DevTools drawer) unless that would cover what the agent is working on, then
 * at the top. Pure so the placement is testable without a layout.
 */

import type { BrowserIntentRect } from "../../domain/browser-agent-intent.js";
import { DEVTOOLS_DRAWER_HEIGHT } from "./BrowserDevtoolsDrawer.js";

/**
 * Height of the dock pill, for the overlap test.
 * @provenance design
 */
export const DOCK_HEIGHT = 46;

/**
 * Gap between the dock and the page edge or the drawer.
 * @provenance design
 */
export const DOCK_MARGIN = 12;

/**
 * Room around the target the dock keeps clear: the cursor and its label hang
 * right of and below the aim point.
 * @provenance design
 */
const TARGET_CLEARANCE = 44;

export interface DockPlacement {
  side: "top" | "bottom";
  /** Distance from the page-area edge on that side. */
  offset: number;
}

/** Space the open DevTools drawer takes at the bottom of a page area of this height. */
export function drawerInset(devtoolsOpen: boolean, boxHeight: number): number {
  return devtoolsOpen ? Math.min(DEVTOOLS_DRAWER_HEIGHT, boxHeight * 0.7) : 0;
}

export function dockPlacement(
  target: BrowserIntentRect | null,
  boxHeight: number,
  devtoolsOpen: boolean
): DockPlacement {
  const bottom = drawerInset(devtoolsOpen, boxHeight) + DOCK_MARGIN;
  const bottomBand = { from: boxHeight - bottom - DOCK_HEIGHT, to: boxHeight - bottom };
  const covers =
    target !== null &&
    target.y - TARGET_CLEARANCE < bottomBand.to &&
    target.y + target.height + TARGET_CLEARANCE > bottomBand.from;
  return covers ? { side: "top", offset: DOCK_MARGIN } : { side: "bottom", offset: bottom };
}
