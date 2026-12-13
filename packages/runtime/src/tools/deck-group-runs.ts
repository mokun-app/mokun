/**
 * Which parts of a stacked slide can become PowerPoint groups. A group takes
 * one z-position, so a card and everything the DOM nests inside it may be
 * grouped only when, in the final stacking order, those parts are one
 * unbroken run that starts with the card itself. A card another part
 * interleaves with stays loose (its nested cards may still group): the slide
 * looks the same either way. A part a group cannot hold (a placeholder: its
 * slide's layout owns it) is not interleaving: it stays outside, above or below
 * the group, and a card it sits in the middle of splits into the runs on either
 * side of it, so the paint order is kept.
 */

/**
 * One stacked part: `id` when it is a card that can head a group, `parent` the nearest enclosing card.
 * A `loose` part is never a group member but still names its enclosing card in `parent`.
 */
export interface StackedPart {
  id?: number | undefined;
  parent?: number | undefined;
  loose?: boolean | undefined;
}

/** A part by its stack index, or a group of nodes in stack order (the head part first). */
export type RunNode = { part: number } | { group: number; members: RunNode[] };

interface Run {
  id: number;
  first: number;
  last: number;
}

/** The stack indices of the loose parts each card encloses (the card's chain of parents, nearest first). */
function looseInside(
  stack: readonly StackedPart[],
  parentOf: ReadonlyMap<number, number | undefined>
): Map<number, number[]> {
  const inside = new Map<number, number[]>();
  stack.forEach((part, index) => {
    if (!part.loose) return;
    const seen = new Set<number>();
    for (let card = part.parent; card !== undefined && !seen.has(card); card = parentOf.get(card)) {
      seen.add(card);
      if (parentOf.has(card)) inside.set(card, [...(inside.get(card) ?? []), index]);
    }
  });
  return inside;
}

/** The runs a card's span splits into at the loose parts it encloses; one-part runs are no group. */
function splitRuns(id: number, first: number, last: number, loose: readonly number[]): Run[] {
  const runs: Run[] = [];
  let from = first;
  for (const at of [...loose.filter((index) => index > first && index < last), last + 1]) {
    if (at - 1 > from) runs.push({ id, first: from, last: at - 1 });
    from = at + 1;
  }
  return runs;
}

/** The stack as a tree: top-level nodes in order, grouped runs nested the way the DOM nests them. */
export function groupRuns(stack: readonly StackedPart[]): RunNode[] {
  const headAt = new Map<number, number>();
  const parentOf = new Map<number, number | undefined>();
  stack.forEach((part, index) => {
    if (part.id === undefined || headAt.has(part.id)) return;
    headAt.set(part.id, index);
    parentOf.set(part.id, part.parent);
  });

  const spans = new Map<number, { first: number; last: number; count: number }>();
  stack.forEach((part, index) => {
    if (part.loose) return;
    const seen = new Set<number>();
    if (part.id !== undefined && headAt.get(part.id) === index) bump(spans, part.id, index);
    for (let card = part.parent; card !== undefined && !seen.has(card); card = parentOf.get(card)) {
      seen.add(card);
      if (headAt.has(card)) bump(spans, card, index);
    }
  });

  const loose = looseInside(stack, parentOf);
  const runs: Run[] = [];
  for (const [id, span] of spans) {
    const own = loose.get(id) ?? [];
    const inside = own.filter((index) => index > span.first && index < span.last).length;
    if (span.first !== headAt.get(id) || span.count + inside !== span.last - span.first + 1) {
      continue;
    }
    runs.push(...splitRuns(id, span.first, span.last, own));
  }
  const ordered = runs
    .sort((a, b) => a.first - b.first || b.last - a.last)
    .filter(
      (run, at, all) =>
        at === 0 || all[at - 1]!.first !== run.first || all[at - 1]!.last !== run.last
    );

  const build = (from: number, to: number, within: readonly Run[]): RunNode[] => {
    const nodes: RunNode[] = [];
    for (let index = from; index <= to; ) {
      const run = within.find((candidate) => candidate.first === index);
      if (run) {
        const inner = within.filter(
          (other) => other !== run && other.first >= run.first && other.last <= run.last
        );
        nodes.push({ group: run.id, members: build(run.first, run.last, inner) });
        index = run.last + 1;
      } else {
        nodes.push({ part: index });
        index += 1;
      }
    }
    return nodes;
  };
  return build(0, stack.length - 1, ordered);
}

function bump(
  spans: Map<number, { first: number; last: number; count: number }>,
  id: number,
  index: number
): void {
  const span = spans.get(id);
  if (span) {
    span.last = index;
    span.count += 1;
  } else spans.set(id, { first: index, last: index, count: 1 });
}

/** Number of groups in a tree. */
export function countGroups(nodes: readonly RunNode[]): number {
  return nodes.reduce(
    (sum, node) => sum + ("group" in node ? 1 + countGroups(node.members) : 0),
    0
  );
}
