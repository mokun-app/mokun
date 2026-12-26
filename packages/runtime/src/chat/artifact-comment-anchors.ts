/**
 * Keeping a comment pin on the element it was written about. A pin's selector
 * is positional (`body > main > p:nth-of-type(2)`), so an edit of the page can
 * leave it pointing at a different element. At pin time the element is also
 * described by a fingerprint — its tag and an excerpt of the text it shows —
 * and whenever pins are read the selector is checked against it: a pin whose
 * selector still names that element stays; one whose element moved follows it
 * to its new selector; one whose element is gone is marked `detached`, never
 * left pointing at the wrong element.
 *
 * A pin on a deck slide, or inside one with a `data-slide-id`, also records
 * that id and where in the slide the element sits (`slidePath`). Its slide is
 * then found by id first, so the pin follows the slide through a reorder or an
 * insert, and the fingerprint only searches within that slide.
 */

import { decodeEntities } from "../utils/html-to-markdown.js";
import { parseEditSelector } from "../tools/artifact/design-edit-selector.js";
import {
  allElements,
  pickerSelectorOf,
  selectElements,
  visibleTextNodes
} from "../tools/artifact/design-html-select.js";
import {
  deckSlideElements,
  deckSlidesAt,
  readDeckSlideNotes
} from "../tools/artifact/design-deck-notes.js";
import { parseHtmlTree, type HtmlElement } from "../utils/html-tree.js";
import { latinEquivalentCutIndex } from "../utils/text-segmentation.js";

export interface ElementFingerprint {
  tag: string;
  /** What the element shows (collapsed, cut), or its accessible label when it shows no text. */
  text: string;
}

/**
 * Dump-size limit (Latin-character equivalents) of a fingerprint's text.
 * @provenance cap
 */
export const FINGERPRINT_TEXT_CHARS = 80;

const LABEL_ATTRIBUTES = ["aria-label", "alt", "title", "placeholder", "value"];

function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Idempotent: a stored excerpt is excerpted again on read, so a cut after a space is trimmed here too. */
function excerpt(text: string): string {
  const flat = collapse(text);
  return flat.slice(0, latinEquivalentCutIndex(flat, FINGERPRINT_TEXT_CHARS)).trimEnd();
}

/** A fingerprint from stored or client data, or undefined when it is not one. */
export function normalizeFingerprint(raw: unknown): ElementFingerprint | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const { tag, text } = raw as Record<string, unknown>;
  return typeof tag === "string" && tag && typeof text === "string"
    ? { tag: tag.toLowerCase().slice(0, 40), text: excerpt(text) }
    : undefined;
}

/** Where a pin sits in a deck slide that has a `data-slide-id`. */
export interface SlideRef {
  slideId: string;
  /** Element-child indices from the slide down to the pinned element; empty = the slide itself. */
  slidePath: number[];
}

/** The slide a stored anchor names, or undefined. */
export function normalizeSlideRef(raw: unknown): SlideRef | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const { slideId, slidePath } = raw as Record<string, unknown>;
  if (typeof slideId !== "string" || !slideId || !Array.isArray(slidePath)) return undefined;
  const path = slidePath.filter((n): n is number => Number.isInteger(n) && n >= 0);
  return path.length === slidePath.length ? { slideId, slidePath: path } : undefined;
}

/** The current slide of a pin that has one, as the Send message names it. */
export interface PinSlide {
  index: number;
  title: string;
}

const elementChildren = (el: HtmlElement): HtmlElement[] =>
  el.children.filter((child): child is HtmlElement => child.kind === "element");

class PageTree {
  readonly root: HtmlElement;
  private readonly texts = new Map<HtmlElement, string>();

  constructor(private readonly html: string) {
    this.root = parseHtmlTree(html);
  }

  fingerprint(element: HtmlElement): ElementFingerprint {
    let text = this.texts.get(element);
    if (text === undefined) {
      const inside = visibleTextNodes(element)
        .map((node) => decodeEntities(this.html.slice(node.start, node.end)))
        .join("");
      const labelled = LABEL_ATTRIBUTES.map((name) => element.attrs.get(name)).find((v) =>
        v?.trim()
      );
      text = excerpt(inside) || excerpt(decodeEntities(labelled ?? ""));
      this.texts.set(element, text);
    }
    return { tag: element.tag, text };
  }

  matches(element: HtmlElement, fingerprint: ElementFingerprint): boolean {
    const own = this.fingerprint(element);
    return own.tag === fingerprint.tag && own.text === fingerprint.text;
  }

  /** The one element a picker selector names, or null. */
  select(selector: string): HtmlElement | null {
    const compounds = parseEditSelector(selector);
    const found = compounds ? selectElements(this.root, compounds) : [];
    return found.length === 1 ? found[0]! : null;
  }
}

/** The slide (with an id) the element a selector names sits in, and its position there; undefined outside such a slide. */
export function slideRefAt(html: string, selector: string): SlideRef | undefined {
  const page = new PageTree(html);
  const element = page.select(selector);
  if (!element) return undefined;
  const [slide] = deckSlidesAt(html, [element.start]);
  const slideElement = slide ? deckSlideElements(page.root)[slide.index] : undefined;
  if (!slide?.id || !slideElement) return undefined;
  const slidePath: number[] = [];
  for (let node = element; node !== slideElement && node.parent; node = node.parent) {
    slidePath.unshift(elementChildren(node.parent).indexOf(node));
  }
  return { slideId: slide.id, slidePath };
}

/** The fingerprint of the element a selector names in the page source; null when it names none (a page built by script). */
export function fingerprintAt(html: string, selector: string): ElementFingerprint | null {
  const page = new PageTree(html);
  const element = page.select(selector);
  return element ? page.fingerprint(element) : null;
}

interface Anchored {
  anchor: { selector: string; fingerprint?: ElementFingerprint } & Partial<SlideRef>;
  detached?: true;
  slide?: PinSlide;
}

/** A pin on a slide, resolved by the slide's id; undefined when the id is not unique on the page (the pin is then checked like any other). */
function reanchorInSlide<C extends Anchored>(
  page: PageTree,
  comment: C,
  ref: SlideRef,
  deck: ReturnType<typeof readDeckSlideNotes>
): C | undefined {
  const named = deck.filter((slide) => slide.id === ref.slideId);
  if (named.length > 1) return undefined;
  const slide = named[0];
  const slideElement = slide ? deckSlideElements(page.root)[slide.index] : undefined;
  if (!slide || !slideElement) return { ...comment, detached: true };
  const fingerprint = comment.anchor.fingerprint;
  let found: HtmlElement | undefined = slideElement;
  for (const at of ref.slidePath) found = found && elementChildren(found)[at];
  if (ref.slidePath.length > 0 && !(found && fingerprint && page.matches(found, fingerprint))) {
    const inside = fingerprint?.text
      ? allElements(slideElement).filter(
          (el) => el !== slideElement && page.matches(el, fingerprint)
        )
      : [];
    found = inside.length === 1 ? inside[0] : undefined;
  }
  if (!found) return { ...comment, detached: true };
  const { index, title } = slide;
  return {
    ...comment,
    anchor: { ...comment.anchor, selector: pickerSelectorOf(page.root, found) },
    slide: { index, title }
  };
}

/** The pins with their selectors checked against the page; see the module comment. */
export function reanchorComments<C extends Anchored>(html: string, comments: readonly C[]): C[] {
  if (!comments.some((comment) => comment.anchor.fingerprint)) return [...comments];
  const page = new PageTree(html);
  const deck = comments.some((comment) => comment.anchor.slideId) ? readDeckSlideNotes(html) : [];
  let everything: HtmlElement[] | null = null;
  return comments.map((comment) => {
    const fingerprint = comment.anchor.fingerprint;
    if (!fingerprint) return comment;
    const ref = normalizeSlideRef(comment.anchor);
    const inSlide = ref && reanchorInSlide(page, comment, ref, deck);
    if (inSlide) return inSlide;
    const here = page.select(comment.anchor.selector);
    if (here && page.matches(here, fingerprint)) return comment;
    everything ??= allElements(page.root);
    const moved = fingerprint.text ? everything.filter((el) => page.matches(el, fingerprint)) : [];
    return moved.length === 1
      ? {
          ...comment,
          anchor: { ...comment.anchor, selector: pickerSelectorOf(page.root, moved[0]!) }
        }
      : { ...comment, detached: true as const };
  });
}
