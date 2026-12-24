/**
 * A double-click on a `page` element goes into that page: the host that shows
 * the live page over the board (`focusPage`) is told where the tile is on
 * screen, so the page can grow out of it and fall back into it.
 */

import { elementBoardRect } from "../whiteboard/whiteboard-geometry.js";
import type { Rect } from "../whiteboard/whiteboard-geometry.js";
import { findOwnedElement } from "../whiteboard/whiteboard-owners.js";
import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import type { WhiteboardHost } from "./host.js";

/** What the hook needs of the editor context. */
export interface PageFocusContext {
  host: Pick<WhiteboardHost, "focusPage">;
  /** The board viewport's top-left in the editor document's client coordinates. */
  viewportRect(): { left: number; top: number };
  /** Board rect → viewport-local screen rect at the current camera. */
  screenRect(rect: Rect): Rect;
}

/** The tile's on-screen rect in client coordinates, or undefined when the element is not on the board. */
export function pageTileRect(
  context: PageFocusContext,
  spec: WhiteboardSpec,
  id: string
): Rect | undefined {
  const found = findOwnedElement(spec, id);
  if (!found) return undefined;
  const local = context.screenRect(elementBoardRect(found.owner, found.element));
  const origin = context.viewportRect();
  return {
    x: origin.left + local.x,
    y: origin.top + local.y,
    width: local.width,
    height: local.height
  };
}

/** Go into the page element `id`; true when the host took it. */
export function enterPageElement(
  context: PageFocusContext,
  spec: WhiteboardSpec,
  id: string
): boolean {
  const found = findOwnedElement(spec, id);
  if (!found || found.element.kind !== "page") return false;
  const rect = pageTileRect(context, spec, id);
  if (!context.host.focusPage || !rect) return false;
  context.host.focusPage(found.element.page, found.element.device, rect);
  return true;
}
