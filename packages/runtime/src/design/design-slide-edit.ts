/**
 * Deleting and duplicating slides of a deck page (the slide strip): whole
 * `[data-slide]` sections of the first deck stage leave or are copied in the
 * page source, so speaker notes go with their slide. A copy gets a
 * `data-slide-id` of its own (ids are never reused); the copies of a block land
 * after its last slide. `follow` names what an edit rule's selector
 * (`design-edits.ts`) has to become: nothing for a deleted slide's element, the
 * element's and its copy's for a duplicated one, the renumbered selector for a
 * slide that moved up or down.
 */

import { refuse, type DesignRefusal } from "./design-error.js";
import type { SlideEdit } from "./design-direct-edit.js";
import { deckSlideElements, elementEnd } from "../tools/artifact/design-deck-notes.js";
import {
  allElements,
  pickerSelectorOf,
  selectOneElement
} from "../tools/artifact/design-html-select.js";
import { parseHtmlTree, type HtmlElement } from "../utils/html-tree.js";

export type SlideEditResult =
  { ok: true; html: string; follow: (selector: string) => string[] } | DesignRefusal;

/**
 * Most slides one edit names (the deck reader's own bound).
 * @provenance cap
 */
const SLIDE_LIMIT = 500;

const ID_ATTRIBUTE = /(\sdata-slide-id\s*=\s*)("[^"]*"|'[^']*'|[^\s"'>]+)/i;

export function parseSlideEdit(raw: Record<string, unknown>): SlideEdit | null {
  const { action, selectors } = raw;
  if (action !== "delete" && action !== "duplicate") return null;
  if (!Array.isArray(selectors) || selectors.length === 0 || selectors.length > SLIDE_LIMIT) {
    return null;
  }
  return selectors.every((entry): entry is string => typeof entry === "string" && entry !== "")
    ? { kind: "slides", action, selectors }
    : null;
}

const elementChildren = (parent: HtmlElement): HtmlElement[] =>
  parent.children.filter((child): child is HtmlElement => child.kind === "element");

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

/** Where the whitespace in front of `at` starts: the line break and indentation an element stands on. */
function gapStart(html: string, at: number): number {
  let start = at;
  while (start > 0 && /\s/.test(html[start - 1]!)) start -= 1;
  return start;
}

/** A `data-slide-id` for the copy of `id` that no slide of the page has. */
function freshId(id: string, taken: Set<string>): string {
  let next = `${id}-copy`;
  for (let at = 2; taken.has(next); at += 1) next = `${id}-copy-${at}`;
  taken.add(next);
  return next;
}

/** The slide's source with an id of its own; a slide without one stays without. */
function copyOf(html: string, slide: HtmlElement, taken: Set<string>): string {
  const id = slide.attrs.get("data-slide-id");
  const start = html.slice(slide.start, slide.contentStart);
  const source = html.slice(slide.contentStart, elementEnd(html, slide));
  if (!id) return start + source;
  const renamed = freshId(id, taken).replace(/"/g, "&quot;");
  return start.replace(ID_ATTRIBUTE, (_, name: string) => `${name}"${renamed}"`) + source;
}

/** The source without the chosen slides and the lines they stood on. */
function without(html: string, chosen: readonly HtmlElement[]): string {
  let out = html;
  for (const slide of [...chosen].reverse()) {
    out = out.slice(0, gapStart(html, slide.start)) + out.slice(elementEnd(html, slide));
  }
  return out;
}

/** The source with a copy of each chosen slide after the last of them, in their order. */
function withCopies(html: string, root: HtmlElement, chosen: readonly HtmlElement[]): string {
  const taken = new Set(allElements(root).flatMap((el) => el.attrs.get("data-slide-id") ?? []));
  const last = chosen[chosen.length - 1]!;
  const gap = html.slice(gapStart(html, last.start), last.start) || "\n";
  const at = elementEnd(html, last);
  const copies = chosen.map((slide) => gap + copyOf(html, slide, taken)).join("");
  return html.slice(0, at) + copies + html.slice(at);
}

export function editDeckSlides(html: string, edit: SlideEdit): SlideEditResult {
  const root = parseHtmlTree(html);
  const slides = deckSlideElements(root);
  const named = new Set(edit.selectors.map((selector) => selectOneElement(root, selector)));
  const chosen = slides.filter((slide) => named.has(slide));
  if (chosen.length === 0 || chosen.length !== named.size) return refuse("deck_slide_not_found");
  const remove = edit.action === "delete";
  if (remove && chosen.length === slides.length) return refuse("deck_last_slide");
  const next = remove ? without(html, chosen) : withCopies(html, root, chosen);

  const after = parseHtmlTree(next);
  const expected = slides.length + (remove ? -chosen.length : chosen.length);
  // Markup with implied end tags may parse into something else once a neighbour is gone.
  if (deckSlideElements(after).length !== expected) return refuse("deck_slide_not_found");

  const stage = slides[0]!.parent!;
  const stagePath = pathOf(stage);
  const before = elementChildren(stage);
  // Where each child of the stage stands afterwards: none, its own place, or also its copy's.
  const places: number[][] = [];
  const lastChosen = before.indexOf(chosen[chosen.length - 1]!);
  const copiedAt = lastChosen + 1;
  let removed = 0;
  before.forEach((child, index) => {
    const picked = chosen.includes(child);
    if (remove) {
      places.push(picked ? [] : [index - removed]);
      if (picked) removed += 1;
      return;
    }
    const own = index > lastChosen ? index + chosen.length : index;
    places.push(picked ? [own, copiedAt + chosen.indexOf(child)] : [own]);
  });

  const follow = (selector: string): string[] => {
    const el = selectOneElement(root, selector);
    if (!el) return [selector];
    const path = pathOf(el);
    const depth = stagePath.length;
    const inside = path.length > depth && stagePath.every((at, index) => path[index] === at);
    if (!inside) return [selector];
    const followed = places[path[depth]!]!.flatMap((place) => {
      const target = elementAt(after, [...stagePath, place, ...path.slice(depth + 1)]);
      if (!target) return [];
      return selectOneElement(after, selector) === target
        ? [selector]
        : [pickerSelectorOf(after, target)];
    });
    return [...new Set(followed)];
  };
  return { ok: true, html: next, follow };
}
