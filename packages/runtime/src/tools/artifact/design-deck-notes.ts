/**
 * The slides of a deck page, read structurally for a presenter view: the
 * stage's `[data-slide]` sections in order (`design-pack/parts/deck-stage.html`),
 * each with its first heading, its speaker notes (`[data-notes]`, which the
 * stage never shows or prints), its `data-slide-id` and a hash of its markup
 * (read from a page file: of everything its picture is drawn from).
 * A page without a stage has no slides.
 */

import { readFileSync, statSync } from "node:fs";
import path from "node:path";

import { decodeEntities } from "../../utils/html-to-markdown.js";
import { latinEquivalentCutIndex, latinEquivalentLength } from "../../utils/text-segmentation.js";
import { sha256 } from "./design-content-key.js";
import { deckPictureKeys } from "./design-deck-picture-key.js";
import { allElements, pickerSelectorOf, selectOneElement } from "./design-html-select.js";
import { RAW_TEXT_TAGS, parseHtmlTree, type HtmlElement } from "../../utils/html-tree.js";

export interface DeckSlideNotes {
  /** Zero-based position among the stage's slides. */
  index: number;
  /** Text of the slide's first heading, empty without one. */
  title: string;
  /** Speaker notes as plain lines (block boundaries become line breaks); empty without any. */
  notes: string;
  /** The slide's `data-slide-id`, empty without one. */
  id: string;
  /** Hash of the slide's normalised markup without its notes (never shown or printed): it moves when the slide is edited, never when the stage toggles it. */
  hash: string;
  /** Edit selector (`design-edit-selector.ts`) that selects exactly this slide in the page file; empty when none can be built. */
  selector: string;
  /** The slide still is one of the copied starter's: clients show it as not written yet while the run writes. */
  starter?: true;
}

const MAX_SLIDES = 500; // @provenance cap
const MAX_TITLE_UNITS = 200;
const MAX_NOTES_UNITS = 4000;
/** @provenance design */
const HASH_HEX_DIGITS = 12;
const MAX_PAGE_BYTES = 8 * 1024 * 1024; // @provenance cap

const HEADINGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);
const LINE_BREAKING = new Set([
  ...HEADINGS,
  "address",
  "article",
  "aside",
  "blockquote",
  "br",
  "dd",
  "div",
  "dl",
  "dt",
  "figcaption",
  "figure",
  "footer",
  "header",
  "hr",
  "li",
  "ol",
  "p",
  "pre",
  "section",
  "table",
  "tr",
  "ul"
]);

/** Marks a block boundary while source whitespace (which never breaks a line) is collapsed. */
const BREAK = "\u0000";

/** The text under `el` with a line break at every block boundary; `skip` prunes subtrees. */
function textOf(html: string, el: HtmlElement, skip: (child: HtmlElement) => boolean): string {
  const parts: string[] = [];
  const visit = (node: HtmlElement): void => {
    for (const child of node.children) {
      if (child.kind === "text") {
        parts.push(decodeEntities(html.slice(child.start, child.end)));
        continue;
      }
      if (RAW_TEXT_TAGS.has(child.tag) || skip(child)) continue;
      const breaks = LINE_BREAKING.has(child.tag);
      if (breaks) parts.push(BREAK);
      visit(child);
      if (breaks) parts.push(BREAK);
    }
  };
  visit(el);
  return parts
    .join("")
    .split(BREAK)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line !== "")
    .join("\n");
}

function bounded(text: string, units: number): string {
  if (latinEquivalentLength(text) <= units) return text;
  return `${text.slice(0, latinEquivalentCutIndex(text, units)).trimEnd()}…`;
}

export const isNotes = (el: HtmlElement): boolean => el.attrs.has("data-notes");

/** Offset after `el`'s end tag (its content end when the source writes none). */
export function elementEnd(html: string, el: HtmlElement): number {
  const close = new RegExp(`^</${el.tag}\\s*>`, "i").exec(
    html.slice(el.contentEnd, el.contentEnd + el.tag.length + 16)
  );
  return el.contentEnd + (close ? close[0].length : 0);
}

/** The slide's markup without its notes elements, which the stage never shows. */
function innerWithoutNotes(html: string, slide: HtmlElement): string {
  const cuts = allElements(slide)
    .filter((el) => el !== slide && isNotes(el) && !insideNotes(el, slide))
    .map((el): [number, number] => [el.start, elementEnd(html, el)])
    .sort((a, b) => a[0] - b[0]);
  let at = slide.contentStart;
  let inner = "";
  for (const [from, to] of cuts) {
    inner += html.slice(at, from);
    at = to;
  }
  return inner + html.slice(at, slide.contentEnd);
}

/** Markup the stage rewrites at runtime (`data-current`, the `data-slide-class` classes), the id itself and the notes are left out. */
function slideHash(html: string, slide: HtmlElement, stage: HtmlElement): string {
  const shown = new Set((stage.attrs.get("data-slide-class") ?? "").split(/\s+/));
  const attrs = [...slide.attrs]
    .filter(([name]) => name !== "data-current" && name !== "data-slide-id")
    .map(([name, value]): [string, string] =>
      name === "class"
        ? [
            name,
            value
              .split(/\s+/)
              .filter((token) => token && !shown.has(token))
              .join(" ")
          ]
        : [name, value]
    )
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([name, value]) => `${name}=${value}`);
  const inner = innerWithoutNotes(html, slide).replace(/\s+/g, " ").trim();
  return sha256(`${attrs.join("\n")}\u0000${inner}`).slice(0, HASH_HEX_DIGITS);
}

/** The picker's selector for the slide, kept only when it selects that slide and nothing else. */
function slideSelector(root: HtmlElement, slide: HtmlElement): string {
  const selector = pickerSelectorOf(root, slide);
  return selectOneElement(root, selector) === slide ? selector : "";
}

function slideNotes(
  html: string,
  slide: HtmlElement,
  index: number,
  stage: HtmlElement,
  root: HtmlElement
): DeckSlideNotes {
  const elements = allElements(slide);
  const heading = elements.find((el) => HEADINGS.has(el.tag) && !insideNotes(el, slide));
  const notes = elements
    .filter((el) => isNotes(el) && !insideNotes(el, slide))
    .map((el) => textOf(html, el, () => false))
    .filter((text) => text !== "")
    .join("\n");
  return {
    index,
    title: heading
      ? bounded(textOf(html, heading, isNotes).replace(/\n/g, " "), MAX_TITLE_UNITS)
      : "",
    notes: bounded(notes, MAX_NOTES_UNITS),
    id: decodeEntities(slide.attrs.get("data-slide-id") ?? "").trim(),
    hash: slideHash(html, slide, stage),
    selector: slideSelector(root, slide)
  };
}

/** Whether `el` sits under a notes element between itself and `slide` (a notes element itself does not count). */
export function insideNotes(el: HtmlElement, slide: HtmlElement): boolean {
  for (let node = el.parent; node && node !== slide; node = node.parent) {
    if (isNotes(node)) return true;
  }
  return false;
}

/** The page's first deck stage and its `[data-slide]` sections; no stage for a page without one. */
function deckStage(html: string): {
  root: HtmlElement;
  stage: HtmlElement | null;
  slides: HtmlElement[];
} {
  return deckStageOf(parseHtmlTree(html));
}

/** `deckStage` of an already parsed page. */
function deckStageOf(root: HtmlElement): {
  root: HtmlElement;
  stage: HtmlElement | null;
  slides: HtmlElement[];
} {
  const stage = allElements(root).find((el) => el.attrs.has("data-deck"));
  if (!stage) return { root, stage: null, slides: [] };
  const slides = stage.children
    .filter(
      (child): child is HtmlElement => child.kind === "element" && child.attrs.has("data-slide")
    )
    .slice(0, MAX_SLIDES);
  return { root, stage, slides };
}

/** The `[data-slide]` elements of a parsed page's first deck stage, in order. */
export const deckSlideElements = (root: HtmlElement): HtmlElement[] => deckStageOf(root).slides;

const stageSlides = (html: string): HtmlElement[] => deckStage(html).slides;

/** The slides of the page's first deck stage; empty for a page without one. */
export function readDeckSlideNotes(html: string): DeckSlideNotes[] {
  const { root, stage, slides } = deckStage(html);
  return stage ? slides.map((slide, index) => slideNotes(html, slide, index, stage, root)) : [];
}

/** The slides of the first deck stage that enclose any of the source offsets (a slide's start tag to its end), by position; none for a page without a stage. */
export function deckSlidesAt(
  html: string,
  offsets: readonly number[]
): Array<Pick<DeckSlideNotes, "index" | "id" | "hash">> {
  const { stage, slides } = deckStage(html);
  if (!stage) return [];
  return slides.flatMap((slide, index) =>
    offsets.some((at) => at >= slide.start && at < slide.contentEnd)
      ? [
          {
            index,
            id: decodeEntities(slide.attrs.get("data-slide-id") ?? "").trim(),
            hash: slideHash(html, slide, stage)
          }
        ]
      : []
  );
}

/**
 * The layout each slide of the first deck stage declares (`data-layout`, the
 * name of a layout of the project's Office template), as the browser reads it;
 * undefined for a slide that declares none.
 */
export function readDeckSlideLayouts(html: string): Array<string | undefined> {
  return stageSlides(html).map((slide) => {
    const layout = decodeEntities(slide.attrs.get("data-layout") ?? "");
    return layout === "" ? undefined : layout;
  });
}

/**
 * `readDeckSlideNotes` of a page file (`html`: its source, when the caller already read it), each
 * `hash` widened to everything the slide's picture is drawn from (`design-deck-picture-key.ts`);
 * a file too large to be a hand-made deck has none.
 */
export function readPageDeckSlideNotes(pageAbs: string, html?: string): DeckSlideNotes[] {
  if (statSync(pageAbs).size > MAX_PAGE_BYTES) return [];
  const source = html ?? readFileSync(pageAbs, "utf8");
  const elements = deckStage(source).slides;
  const slides = readDeckSlideNotes(source);
  const keys = deckPictureKeys(
    source,
    path.dirname(pageAbs),
    elements.map((el, index) => ({
      start: el.start,
      end: elementEnd(source, el),
      markupHash: slides[index]!.hash
    }))
  );
  return slides.map((slide, index) => ({ ...slide, hash: keys[index]! }));
}
