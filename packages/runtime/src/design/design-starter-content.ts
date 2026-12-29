/**
 * Whether a page still carries the content of the starter it was copied from,
 * decided by comparing the two documents' own text: the visible text nodes of
 * a page, the slides of a deck. No word is read, so it holds in any language.
 */

import { decodeEntities } from "../utils/html-to-markdown.js";
import { parseHtmlTree, type HtmlElement } from "../utils/html-tree.js";
import { deckSlideElements, isNotes } from "../tools/artifact/design-deck-notes.js";

/** Elements whose text is never part of what a page shows. */
const UNSHOWN = new Set(["script", "style", "title", "template", "head"]);

export interface StarterContent {
  /** Occurrences of every visible text run of the starter. */
  runs: ReadonlyMap<string, number>;
  /** One signature per deck slide of the starter; empty when it is no deck. */
  slides: ReadonlySet<string>;
}

function textRuns(html: string, el: HtmlElement, into: string[] = []): string[] {
  for (const child of el.children) {
    if (child.kind === "text") {
      const text = decodeEntities(html.slice(child.start, child.end)).replace(/\s+/g, " ").trim();
      if (text !== "") into.push(text);
    } else if (!UNSHOWN.has(child.tag) && !isNotes(child)) {
      textRuns(html, child, into);
    }
  }
  return into;
}

/** A slide's text, or its markup when it has none (a picture-only slide). */
function slideSignature(html: string, slide: HtmlElement): string {
  const runs = textRuns(html, slide);
  return runs.length > 0
    ? runs.join("\n")
    : html.slice(slide.contentStart, slide.contentEnd).replace(/\s+/g, " ").trim();
}

function parsed(html: string): { root: HtmlElement; slides: HtmlElement[] } {
  const root = parseHtmlTree(html);
  return { root, slides: deckSlideElements(root) };
}

export function readStarterContent(html: string): StarterContent {
  const { root, slides } = parsed(html);
  const runs = new Map<string, number>();
  for (const run of textRuns(html, root)) runs.set(run, (runs.get(run) ?? 0) + 1);
  return { runs, slides: new Set(slides.map((slide) => slideSignature(html, slide))) };
}

/** The positions of a deck page's slides that are still one of the starter's. */
export function starterSlideIndexes(starter: StarterContent, html: string): Set<number> {
  const { slides } = parsed(html);
  return new Set(
    slides.flatMap((slide, index) =>
      starter.slides.has(slideSignature(html, slide)) ? [index] : []
    )
  );
}

/**
 * The page still shows the starter rather than the user's content: a deck while
 * its first slide is one of the starter's, any other page while most of its
 * text runs are the starter's. A page without text is judged by its bytes alone
 * (the caller's digest), so this answers false for it.
 */
export function showsStarterContent(starter: StarterContent, html: string): boolean {
  const { root, slides } = parsed(html);
  if (starter.slides.size > 0 && slides[0]) {
    return starter.slides.has(slideSignature(html, slides[0]));
  }
  const left = new Map(starter.runs);
  const runs = textRuns(html, root);
  let inherited = 0;
  for (const run of runs) {
    const count = left.get(run) ?? 0;
    if (count === 0) continue;
    left.set(run, count - 1);
    inherited++;
  }
  return inherited * 2 > runs.length;
}
