/**
 * The order a presentation takes the design's pages in, from the board: it
 * starts at the page it was started on and follows each page's outgoing arrow;
 * where the arrows end it goes on at the next tile in reading order and
 * follows that tile's arrows in turn. Pages the board does not hold come last,
 * in the order the design lists them. The Mac client walks the same way
 * (`DesignFlowOrder.swift`).
 */

/** What `getDesignBoard` says of the board: page ids of its tiles and the arrows between them. */
export interface BoardFlows {
  tiles: string[];
  arrows: Array<{ from: string; to: string }>;
}

export const NO_FLOWS: BoardFlows = { tiles: [], arrows: [] };

/** The pages of `pages` (design page ids) in presentation order, starting at `start`. */
export function flowSequence(
  flows: BoardFlows,
  start: string | null,
  pages: readonly string[]
): string[] {
  const allowed = new Set(pages);
  const sequence: string[] = [];
  const visited = new Set<string>();
  const follow = (seed: string | null | undefined): void => {
    let page = seed ?? undefined;
    while (page !== undefined && allowed.has(page) && !visited.has(page)) {
      visited.add(page);
      sequence.push(page);
      const from = page;
      page = flows.arrows.find(
        (arrow) => arrow.from === from && allowed.has(arrow.to) && !visited.has(arrow.to)
      )?.to;
    }
  };
  for (const seed of [start, ...flows.tiles, ...pages]) follow(seed);
  return sequence;
}
