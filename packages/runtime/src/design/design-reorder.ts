/**
 * Moving an element before or after a sibling in the page source. The text
 * between siblings (indentation, comments, inline text) stays where it is and
 * only the elements swap places, so a reordered list keeps its formatting.
 * The result is read back: when the browser's own parsing would not give the
 * parent exactly the order asked for (an element with an omitted end tag that
 * the next sibling no longer closes), nothing is written.
 *
 * The page's edits block (`design-edits.ts`) addresses elements by the
 * picker's position-based selectors, which a move changes: `moved` names the
 * selector an edit rule needs afterwards so it stays on its element.
 */

import { refuse, type DesignRefusal } from "./design-error.js";
import { selectOneElement, pickerSelectorOf } from "../tools/artifact/design-html-select.js";
import { parseHtmlTree, type HtmlElement } from "../utils/html-tree.js";

export interface ReorderEdit {
  selector: string;
  relativeTo: string;
  position: "before" | "after";
  /** Siblings that move with `selector`, as one block in this order after it. */
  with?: readonly string[];
}

export type ReorderResult =
  | {
      ok: true;
      html: string;
      /** The selector that names the element `selector` named, after the move. */
      moved: (selector: string) => string;
    }
  | DesignRefusal;

const UNPLACEABLE = refuse("edit_reorder_unplaceable");

/** A rule written against a position (`:nth-of-type(2)`) follows its element; one written against a class or id does not move. */
const POSITIONAL = /:(?:nth|first|last)-/;

const elementChildren = (parent: HtmlElement): HtmlElement[] =>
  parent.children.filter((child): child is HtmlElement => child.kind === "element");

/** Offset after the element's end tag; an element whose end is implied ends where its content does. */
function elementEnd(html: string, el: HtmlElement): number {
  const tag = el.tag.replace(/[^\w:-]/g, "");
  const closing = new RegExp(`</${tag}(?![^\\s/>])`, "iy");
  closing.lastIndex = el.contentEnd;
  if (!closing.test(html)) return el.contentEnd;
  const close = html.indexOf(">", el.contentEnd);
  return close === -1 ? html.length : close + 1;
}

/** Index of each ancestor among its parent's element children, from the document down. */
function pathOf(el: HtmlElement): number[] {
  const path: number[] = [];
  for (let node: HtmlElement | null = el; node?.parent; node = node.parent) {
    path.unshift(elementChildren(node.parent).indexOf(node));
  }
  return path;
}

function elementAt(root: HtmlElement, path: readonly number[]): HtmlElement | null {
  let node: HtmlElement | undefined = root;
  for (const index of path) node = node && elementChildren(node)[index];
  return node ?? null;
}

const countElements = (root: HtmlElement): number =>
  elementChildren(root).reduce((sum, child) => sum + 1 + countElements(child), 0);

/** Siblings in the order asked for: the `moving` block out of its places and next to `anchor`. */
function reordered(
  siblings: readonly HtmlElement[],
  moving: readonly HtmlElement[],
  anchor: HtmlElement,
  position: "before" | "after"
): HtmlElement[] {
  const rest = siblings.filter((sibling) => !moving.includes(sibling));
  rest.splice(rest.indexOf(anchor) + (position === "after" ? 1 : 0), 0, ...moving);
  return rest;
}

/** The elements' source, in `order`, between the gaps the siblings leave in their old places. */
function respliced(
  html: string,
  siblings: readonly HtmlElement[],
  order: readonly HtmlElement[]
): string | null {
  const ranges = new Map(siblings.map((el) => [el, [el.start, elementEnd(html, el)] as const]));
  // Elements the source does not write (an implied `tbody`) have no text to move.
  if (siblings.some((el) => el.contentStart === el.start)) return null;
  const first = ranges.get(siblings[0]!)![0];
  let out = html.slice(0, first);
  let previousEnd = first;
  for (const [index, el] of order.entries()) {
    const [start, end] = ranges.get(siblings[index]!)!;
    if (start < previousEnd) return null;
    if (index > 0) out += html.slice(previousEnd, start);
    const [movedStart, movedEnd] = ranges.get(el)!;
    out += html.slice(movedStart, movedEnd);
    previousEnd = end;
  }
  return out + html.slice(previousEnd);
}

export function reorderSiblings(html: string, edit: ReorderEdit): ReorderResult {
  const root = parseHtmlTree(html);
  const block = [edit.selector, ...(edit.with ?? [])].map((selector) =>
    selectOneElement(root, selector)
  );
  const anchor = selectOneElement(root, edit.relativeTo);
  if (!anchor || block.some((el) => !el)) return refuse("edit_target_missing");
  const moving = block as HtmlElement[];
  const parent = moving[0]!.parent;
  if (
    !parent ||
    new Set(moving).size !== moving.length ||
    moving.some((el) => el === anchor || el.parent !== parent) ||
    parent !== anchor.parent
  ) {
    return UNPLACEABLE;
  }
  if (parent.tag === "#document" || parent.tag === "html" || parent.tag === "head") {
    return UNPLACEABLE;
  }
  const siblings = elementChildren(parent);
  const order = reordered(siblings, moving, anchor, edit.position);
  if (order.every((el, index) => el === siblings[index])) return UNPLACEABLE;
  const next = respliced(html, siblings, order);
  if (next === null) return UNPLACEABLE;

  const after = parseHtmlTree(next);
  const parentPath = pathOf(parent);
  const placed = elementAt(after, parentPath);
  const sameOrder =
    !!placed &&
    elementChildren(placed).length === order.length &&
    elementChildren(placed).every((el, index) => el.tag === order[index]!.tag) &&
    countElements(after) === countElements(root);
  if (!sameOrder) return UNPLACEABLE;

  const newIndex = new Map(order.map((el, index) => [siblings.indexOf(el), index]));
  const moved = (selector: string): string => {
    if (!POSITIONAL.test(selector)) return selector;
    const el = selectOneElement(root, selector);
    if (!el) return selector;
    const path = pathOf(el);
    const depth = parentPath.length;
    const inside = parentPath.every((at, index) => path[index] === at);
    if (!inside || path.length <= depth) return selector;
    const target = elementAt(after, [
      ...path.slice(0, depth),
      newIndex.get(path[depth]!)!,
      ...path.slice(depth + 1)
    ]);
    return target ? pickerSelectorOf(after, target) : selector;
  };
  return { ok: true, html: next, moved };
}
