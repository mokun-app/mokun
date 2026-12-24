/**
 * Bounds of a board's content — frames (plus their name chips), free items,
 * and every connector's whole route, bends and curves included. Fit-to-view,
 * the minimap, the HTML page size, and the PNG/PDF export region all measure
 * here, so a detour drawn on screen is never cut off in an export.
 * Browser-safe.
 */

import { connectorLayout } from "./whiteboard-connector-route.js";
import { elementBounds, pointsBounds, type Rect } from "./whiteboard-geometry.js";
import { boardOwner, findOwnedElement } from "./whiteboard-owners.js";
import type { WhiteboardSpec } from "./whiteboard-spec-types.js";

/**
 * Bounds of the board's content. With `frameIds`, only those frames — and
 * the connectors whose attached ends all sit on them.
 */
export function boardBounds(
  spec: WhiteboardSpec,
  frameIds?: ReadonlyArray<string>
): Rect | undefined {
  const rects: Rect[] = spec.frames
    .filter((frame) => !frame.hidden && (!frameIds || frameIds.includes(frame.id)))
    .map((frame) => frame.box);
  if (!frameIds) {
    const board = boardOwner(spec);
    for (const element of board.elements) rects.push(elementBounds(board, element));
  }
  const onFrames = (id: string): boolean =>
    frameIds!.includes(id) || frameIds!.includes(findOwnedElement(spec, id)?.owner.id ?? "\u0000");
  for (const connector of spec.connectors ?? []) {
    if (frameIds) {
      const ends = [connector.from, connector.to].filter((end): end is string => end !== undefined);
      if (ends.length === 0 || !ends.every(onFrames)) continue;
    }
    const layout = connectorLayout(spec, connector);
    if (layout) rects.push(pointsBounds(layout.points));
  }
  if (rects.length === 0) return undefined;
  const minX = Math.min(...rects.map((rect) => rect.x));
  const minY = Math.min(...rects.map((rect) => rect.y));
  const maxX = Math.max(...rects.map((rect) => rect.x + rect.width));
  const maxY = Math.max(...rects.map((rect) => rect.y + rect.height));
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}
