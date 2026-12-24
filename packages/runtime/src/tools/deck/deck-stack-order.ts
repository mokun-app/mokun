/**
 * The stacking order of an editable deck slide that keeps cards whole. The
 * browser paints a slide in one total order, but z-order only decides between
 * parts whose frames overlap: two parts that do not may swap without any
 * visible change. So a part must stay above every earlier-painted part it
 * overlaps, and is otherwise free; within that freedom each card's DOM members
 * are placed right after the card, which lets `deck-group-runs.ts` write them
 * as one PowerPoint group (a card whose list items are positioned is otherwise
 * interleaved by the next card's text in the browser's order).
 */

/** A rectangle in the slide's pixel space. */
export interface Frame {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** One part in paint order (bottom to top): its frame, `id` when it heads a card, `parent` the card enclosing it. */
export interface StackEntry extends Frame {
  id?: number | undefined;
  parent?: number | undefined;
}

/** Whether two frames share area; frames that only touch, or have none, do not. */
export const framesOverlap = (a: Frame, b: Frame): boolean =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0 &&
  Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0;

/** For each entry, the stack indices of the cards that contain it (nearest first, never itself). */
function enclosingCards(entries: readonly StackEntry[], headAt: ReadonlyMap<number, number>) {
  return entries.map((entry, index) => {
    const cards: number[] = [];
    const seen = new Set<number>();
    for (
      let card = entry.parent;
      card !== undefined && !seen.has(card);
      card = entries[headAt.get(card) ?? -1]?.parent
    ) {
      seen.add(card);
      const head = headAt.get(card);
      if (head !== undefined && head !== index) cards.push(head);
    }
    return cards;
  });
}

/**
 * A permutation of the entries' indices, bottom to top. Every entry stays above
 * the earlier ones it overlaps; among the entries that may go next, the members
 * of the most recently opened card that still has some come first, else the
 * earliest painted.
 */
export function orderByOverlap(entries: readonly StackEntry[]): number[] {
  const count = entries.length;
  const blockers = new Array<number>(count).fill(0);
  const above: number[][] = entries.map(() => []);
  for (let low = 0; low < count; low += 1) {
    for (let high = low + 1; high < count; high += 1) {
      if (framesOverlap(entries[low]!, entries[high]!)) {
        above[low]!.push(high);
        blockers[high]! += 1;
      }
    }
  }

  const headAt = new Map<number, number>();
  entries.forEach((entry, index) => {
    if (entry.id !== undefined && !headAt.has(entry.id)) headAt.set(entry.id, index);
  });
  const cards = enclosingCards(entries, headAt);
  const members = new Map<number, number[]>();
  cards.forEach((chain, index) => {
    for (const head of chain) members.set(head, [...(members.get(head) ?? []), index]);
  });
  const unplaced = new Map([...members].map(([head, list]) => [head, list.length]));

  const placed = new Array<boolean>(count).fill(false);
  const open: number[] = [];
  const free = (index: number): boolean => !placed[index] && blockers[index] === 0;
  const order: number[] = [];
  while (order.length < count) {
    let next = -1;
    for (let at = open.length - 1; at >= 0 && next < 0; at -= 1) {
      next = members.get(open[at]!)!.find(free) ?? -1;
    }
    if (next < 0) next = placed.findIndex((done, index) => !done && blockers[index] === 0);
    // Constraints follow paint order, so a free entry always exists; keep the order if not.
    if (next < 0) next = placed.indexOf(false);
    placed[next] = true;
    order.push(next);
    for (const index of above[next]!) blockers[index]! -= 1;
    for (const head of cards[next]!) unplaced.set(head, unplaced.get(head)! - 1);
    for (let at = open.length - 1; at >= 0; at -= 1) {
      if (unplaced.get(open[at]!) === 0) open.splice(at, 1);
    }
    if (entries[next]!.id !== undefined && headAt.get(entries[next]!.id!) === next) {
      if ((unplaced.get(next) ?? 0) > 0) open.push(next);
    }
  }
  return order;
}
