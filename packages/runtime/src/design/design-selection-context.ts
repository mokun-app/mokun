/**
 * A selection in a design viewer, prepared for its page reference
 * (`formatPickedElementReference`): the selected elements budgeted against the
 * live window, their markup read from the page file (what a patch has to
 * match — the live DOM differs in injected styles and normalized attributes),
 * and the scope paragraph that makes an edit of the selection a narrow one.
 * The paragraph names only tools the surface offers.
 */

import {
  type PickedSlide,
  type PickedElementSurface
} from "../tools/browser-pane/browser-pane-pick-reference.js";
import {
  pickedElementSelector,
  type PickedElement
} from "../tools/browser-pane/browser-pane-picked-element.js";
import { scaleToolBudget } from "../utils/tool-call-context.js";
import { latinEquivalentCutIndex } from "../utils/text-segmentation.js";
import { deckSlidesAt } from "../tools/artifact/design-deck-notes.js";
import { parseEditSelector } from "../tools/artifact/design-edit-selector.js";
import { selectElements } from "../tools/artifact/design-html-select.js";
import { parseHtmlTree, VOID_TAGS } from "../utils/html-tree.js";

/**
 * Markup of the whole selection at the core default window: about thirty
 * lines of a card-sized component per element for a handful of elements.
 * @provenance design
 */
const SELECTION_HTML_BASE_CHARS = 6_000;
/** Floor per element, so a large selection still shows each element's opening markup. @provenance design */
const SELECTION_HTML_MIN_CHARS = 300;
/** Visible text of the whole selection at the default window. @provenance design */
const SELECTION_TEXT_BASE_CHARS = 2_400;
/** @provenance design */
const SELECTION_TEXT_MIN_CHARS = 80;
/** Computed-style summary per selection at the default window. @provenance design */
const SELECTION_STYLES_BASE_CHARS = 1_600;
/** @provenance design */
const SELECTION_STYLES_MIN_CHARS = 120;

function clip(value: string, max: number): { text: string; clipped: boolean } {
  const cut = latinEquivalentCutIndex(value, max);
  return cut >= value.length
    ? { text: value, clipped: false }
    : { text: value.slice(0, cut).trimEnd(), clipped: true };
}

/** Where the element sits in the page file (start tag to end tag), or null when the selector names no single element. */
export function sourceOuterRange(
  pageHtml: string,
  selector: string
): { start: number; end: number } | null {
  const compounds = parseEditSelector(selector);
  if (!compounds) return null;
  const found = selectElements(parseHtmlTree(pageHtml), compounds);
  if (found.length !== 1) return null;
  const element = found[0]!;
  if (element.contentEnd < element.contentStart) return null;
  const closes = pageHtml.startsWith("</", element.contentEnd);
  const end = VOID_TAGS.has(element.tag)
    ? element.contentStart
    : closes
      ? pageHtml.indexOf(">", element.contentEnd) + 1
      : element.contentEnd;
  return end > element.start ? { start: element.start, end } : null;
}

/** The spans sorted and joined where they touch or overlap. */
export function mergeRanges(
  ranges: ReadonlyArray<{ start: number; end: number }>
): Array<{ start: number; end: number }> {
  const merged: Array<{ start: number; end: number }> = [];
  for (const range of [...ranges].sort((a, b) => a.start - b.start)) {
    const last = merged.at(-1);
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
    else merged.push({ start: range.start, end: range.end });
  }
  return merged;
}

/** Where the whole selection sits in the page file (merged spans), or null when one of its selectors names no single element. */
export function selectionRanges(
  pageHtml: string,
  selectors: readonly string[]
): Array<{ start: number; end: number }> | null {
  const found: Array<{ start: number; end: number }> = [];
  for (const selector of selectors) {
    const range = sourceOuterRange(pageHtml, selector);
    if (!range) return null;
    found.push(range);
  }
  return found.length > 0 ? mergeRanges(found) : null;
}

/** The element's markup in the page file: start tag to end tag, or null when the selector names no single element. */
export function sourceOuterHtml(pageHtml: string, selector: string): string | null {
  const range = sourceOuterRange(pageHtml, selector);
  return range ? pageHtml.slice(range.start, range.end) : null;
}

/** Characters of page-file markup each of `selected` elements may show at this window. */
function selectionHtmlShare(selected: number, windowTokens?: number): number {
  return Math.max(
    SELECTION_HTML_MIN_CHARS,
    Math.floor(scaleToolBudget(SELECTION_HTML_BASE_CHARS, windowTokens) / Math.max(1, selected))
  );
}

/**
 * One of `selected` elements' markup in the page file, clipped to its share of
 * the window like a picked selection's; null when the selector names no single element.
 */
export function sourceOuterExcerpt(
  pageHtml: string,
  selector: string,
  selected: number,
  windowTokens?: number
): { html: string; clipped: boolean } | null {
  const source = sourceOuterHtml(pageHtml, selector);
  if (source === null) return null;
  const { text, clipped } = clip(source, selectionHtmlShare(selected, windowTokens));
  return { html: text, clipped };
}

/** The deck slides enclosing the selected elements in a page file; none when the page has no stage or no selector names a single element in it. */
export function selectionSlides(pageHtml: string, selectors: readonly string[]): PickedSlide[] {
  const starts = selectors.flatMap((selector) => {
    const range = sourceOuterRange(pageHtml, selector);
    return range ? [range.start] : [];
  });
  return starts.length > 0 ? deckSlidesAt(pageHtml, starts) : [];
}

/**
 * The selection kept within budget: `html` read from the page file where the
 * selector names one element in it (not inside a shadow root or frame), text,
 * markup and style summaries clipped to their share of the window. Every
 * clipped field is flagged as an excerpt.
 */
export function budgetSelection(
  elements: readonly PickedElement[],
  pageHtml: string | null,
  windowTokens?: number
): PickedElement[] {
  const share = (base: number, min: number): number =>
    Math.max(min, Math.floor(scaleToolBudget(base, windowTokens) / Math.max(1, elements.length)));
  const htmlMax = selectionHtmlShare(elements.length, windowTokens);
  const textMax = share(SELECTION_TEXT_BASE_CHARS, SELECTION_TEXT_MIN_CHARS);
  const stylesMax = share(SELECTION_STYLES_BASE_CHARS, SELECTION_STYLES_MIN_CHARS);
  return elements.map((element) => {
    const source =
      pageHtml !== null && !element.shadow && !element.frameUrl
        ? sourceOuterHtml(pageHtml, pickedElementSelector(element.path))
        : null;
    const html = clip(source ?? element.html, htmlMax);
    const text = clip(element.text, textMax);
    const { computedStyles, ...rest } = element;
    const styles: Record<string, string> = {};
    let used = 0;
    for (const [property, value] of Object.entries(computedStyles ?? {})) {
      used += property.length + value.length + 4;
      if (used > stylesMax) break;
      styles[property] = value;
    }
    return {
      ...rest,
      text: text.text,
      textTruncated: element.textTruncated || text.clipped,
      html: html.text,
      htmlTruncated: source !== null ? html.clipped : element.htmlTruncated || html.clipped,
      ...(source !== null ? { htmlFromSource: true } : {}),
      ...(Object.keys(styles).length > 0 ? { computedStyles: styles } : {})
    };
  });
}

/**
 * Tools that change a page by a narrow edit, per surface: a chat (Design tab
 * and Canvas) offers `artifact` (action patch) and `workspace_replace`; a code session
 * only `workspace_replace` (its HTML artifact tools are chat-only). None for a
 * surface that is not a design viewer.
 */
const NARROW_EDIT_TOOLS: Readonly<Record<PickedElementSurface, readonly string[]>> = {
  "browser-pane": [],
  "design-preview": ["artifact", "workspace_replace"],
  canvas: ["artifact", "workspace_replace"],
  "code-viewer": ["workspace_replace"]
};

/** How a narrow-edit tool is named: the artifact frontdoor needs its action. */
function narrowEditCall(name: string): string {
  return name === "artifact" ? "`artifact` (action=patch)" : `\`${name}\``;
}

/** The scope paragraph of a selection's reference; undefined on a surface without a page file to patch. */
export function selectionScope(
  surface: PickedElementSurface,
  selected: number
): string | undefined {
  const tools = NARROW_EDIT_TOOLS[surface];
  if (tools.length === 0) return undefined;
  const subject =
    selected > 1
      ? "the selected elements and what is inside them"
      : "the selected element and what is inside it";
  return [
    "Scope of an edit:",
    `- If this request changes the page, change only ${subject}: a narrow edit with ${tools.map(narrowEditCall).join(" or ")} on the markup above, and keep the rest of the page file byte-identical. Do not rewrite the page for this.`,
    "- If the markup above is an excerpt, read the page file around the element first."
  ].join("\n");
}
