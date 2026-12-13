import { collectText, findAllDeep, parseXml } from "../tools/document/xml-lite.js";
import { resolvePartPath } from "../tools/document/zip-read.js";
import type { OoxmlPackage } from "../tools/office-edit/ooxml-package.js";
import { rels } from "../tools/office-edit/pptx-template-master.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { readTemplateStructure } from "./design-system-office-catalog.js";
import {
  placeholderType,
  shownSlides,
  type DeckSlide
} from "./design-system-office-components-read.js";
import { convertSlideToHtml } from "./office-slide-html/index.js";
import { escapeHtml } from "./office-slide-html/html.js";
import { EMPTY, at, shapeChildren, localName } from "./office-slide-html/xml.js";

/**
 * A presentation as a deck page: the deck stage (`design-pack/parts/deck-stage.html`)
 * with one `<section data-slide>` per shown slide, each the exact snippet
 * `convertSlideToHtml` writes, its speaker notes in an `aside[data-notes]` and a
 * `data-slide-id` taken from the slide's id in the package. A picture a slide
 * shows lands in `media/` beside the page; one the browser cannot show (EMF,
 * WMF) stays an image slot. Hidden slides are not in the deck.
 */

/**
 * Slides a deck page holds; a longer presentation is refused rather than cut.
 * @provenance cap
 */
export const MAX_DECK_SLIDES = 500;

const MEDIA_DIR = "media";
const WEB_IMAGE = /\.(?:png|jpe?g|gif|svg|webp|avif)$/i;
const STAGE_CLOSING = "</div>\n</body>\n</html>\n";
const TITLE_ELEMENT = /<title>[\s\S]*?<\/title>/i;
const SLIDE_OPENING = "<section data-slide";
const SLIDE_CLOSING = "</section>";

export interface DeckFromPresentation {
  /** The complete deck page. */
  html: string;
  /** Pictures of the slides by path beside the page (`media/<file>`). */
  media: Map<string, Uint8Array>;
  /** Slides in the page. */
  slides: number;
}

/** The notes of a slide: the paragraphs of its notes page's body placeholders. */
function slideNotes(pkg: OoxmlPackage, slidePart: string): string[] {
  const rel = rels(pkg, slidePart).find((entry) => entry.type.endsWith("/notesSlide"));
  const part = rel && !rel.external ? resolvePartPath(slidePart, rel.target) : undefined;
  const tree = part ? at(parseXml(pkg.text(part) ?? ""), "notes/cSld/spTree") : undefined;
  if (!tree) return [];
  return shapeChildren(tree)
    .filter((shape) => localName(shape.name) === "sp" && placeholderType(shape) === "body")
    .flatMap((shape) => findAllDeep(at(shape, "txBody") ?? EMPTY, "p"))
    .map((paragraph) => collectText(paragraph).trim())
    .filter((text) => text !== "");
}

/** The slide's section with its id and notes written into it. */
function withIdentity(html: string, slide: DeckSlide, notes: readonly string[]): string {
  const marked = html.replace(
    SLIDE_OPENING,
    `${SLIDE_OPENING} data-slide-id="slide-${slide.slideId}"`
  );
  if (notes.length === 0) return marked;
  const aside = `<aside data-notes>${notes.map((line) => `<p>${escapeHtml(line)}</p>`).join("")}</aside>`;
  return `${marked.slice(0, marked.length - SLIDE_CLOSING.length)}${aside}${SLIDE_CLOSING}`;
}

/** The pictures a conversion links, collected as the converter asks for each media part. */
function mediaCollector(pkg: OoxmlPackage, files: Map<string, Uint8Array>) {
  return (part: string): string | undefined => {
    const bytes = WEB_IMAGE.test(part) ? pkg.bytes(part) : null;
    if (!bytes) return undefined;
    const name = part.slice(part.lastIndexOf("/") + 1);
    files.set(`${MEDIA_DIR}/${name}`, bytes);
    return `${MEDIA_DIR}/${name}`;
  };
}

/**
 * The deck page of `pkg` on `stage` (the opening of the deck stage page, its
 * stage element left open). Throws with the slide's number when one cannot be
 * converted: a deck with a hole in it is not the presentation.
 */
export function deckFromPresentation(
  pkg: OoxmlPackage,
  input: { stage: string; title: string }
): DeckFromPresentation {
  const slides = shownSlides(pkg);
  if (slides.length === 0) throw new Error("the presentation has no slides");
  if (slides.length > MAX_DECK_SLIDES) {
    throw new Error(
      `the presentation has ${slides.length} slides; a deck page holds ${MAX_DECK_SLIDES}`
    );
  }
  const structure = readTemplateStructure(pkg);
  const media = new Map<string, Uint8Array>();
  const resolve = mediaCollector(pkg, media);
  const approximated = new Set<string>();
  const sections = slides.map((slide) => {
    try {
      const { html, notes } = convertSlideToHtml(pkg, slide.part, {
        structure,
        tokens: [],
        media: resolve
      });
      for (const note of notes) approximated.add(note);
      return withIdentity(html, slide, slideNotes(pkg, slide.part));
    } catch (error) {
      throw new Error(
        `slide ${slide.position} could not be converted: ${unknownErrorMessage(error)}`
      );
    }
  });
  const comment =
    approximated.size > 0
      ? `<!-- Converted from a PowerPoint file. Approximated: ${[...approximated].join("; ").replaceAll("--", "- -")} -->\n`
      : "";
  const head = input.stage.replace(
    TITLE_ELEMENT,
    () => `<title>${escapeHtml(input.title)}</title>`
  );
  return {
    html: `${head}${comment}${sections.join("\n")}\n${STAGE_CLOSING}`,
    media,
    slides: slides.length
  };
}
