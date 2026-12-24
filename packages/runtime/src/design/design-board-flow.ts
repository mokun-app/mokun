/**
 * What a presentation reads off the design board: the pages' tiles in reading
 * order and the arrows between them (drawn and derived alike). A client walks
 * them from the tile it starts at — the next page is the one its outgoing
 * arrow points to, and once the arrows run out the remaining tiles follow in
 * reading order.
 */

import { elementBoardRect } from "../whiteboard/whiteboard-geometry.js";
import { elementOwners } from "../whiteboard/whiteboard-owners.js";
import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";

export interface BoardFlows {
  /** Page ids (`<sessionId>/<ref>`) of the tiles, top to bottom, left to right. */
  tiles: string[];
  /** Arrows between two tiles, in the board's connector order. */
  arrows: Array<{ from: string; to: string }>;
}

/** The tiles and the page-to-page arrows of a design board. */
export function boardFlows(spec: WhiteboardSpec): BoardFlows {
  const placed: Array<{ page: string; x: number; y: number }> = [];
  const pageOf = new Map<string, string>();
  for (const owner of elementOwners(spec)) {
    for (const element of owner.elements) {
      if (element.kind !== "page" || element.missing) continue;
      pageOf.set(element.id, element.page);
      if (placed.some((tile) => tile.page === element.page)) continue;
      const rect = elementBoardRect(owner, element);
      placed.push({ page: element.page, x: rect.x, y: rect.y });
    }
  }
  placed.sort((a, b) => a.y - b.y || a.x - b.x);
  const arrows = (spec.connectors ?? []).flatMap((connector) => {
    if (connector.style === "line") return [];
    const from = connector.from === undefined ? undefined : pageOf.get(connector.from);
    const to = connector.to === undefined ? undefined : pageOf.get(connector.to);
    return from !== undefined && to !== undefined && from !== to ? [{ from, to }] : [];
  });
  return { tiles: placed.map((tile) => tile.page), arrows };
}
