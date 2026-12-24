/**
 * Which hyperlinks of a deck page an editable PowerPoint keeps. The page
 * reports every link the browser resolved (`deck-link-script.ts`); only a
 * target a slide can safely open survives: a web or mail address, a phone
 * number, or another slide of the deck. Every other scheme (`javascript:`,
 * `data:`, `file:` …) is dropped, so a deck never carries a link that runs
 * code or reaches into the viewer's disk.
 */

import { xmlSafeText, type PptxHyperlink } from "./artifact-export-pptx.js";
import type { SlideLayer } from "./artifact-export-pptx-layers.js";
import type { SlideTable } from "./artifact-export-pptx-tables.js";
import type { DeckLink } from "../deck/deck-link-script.js";
import type { DeckSlideText } from "../deck/deck-slide-text-script.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/** URL schemes a PowerPoint hyperlink may open. */
const LINKABLE_SCHEMES: ReadonlySet<string> = new Set(["http:", "https:", "mailto:", "tel:"]);

/** The link a deck of `slideCount` slides can keep, or undefined. */
export function keepableLink(link: DeckLink | undefined, slideCount: number): DeckLink | undefined {
  if (!link) return undefined;
  const title = xmlSafeText(link.title ?? "").trim();
  const tooltip = title ? { title } : {};
  if (link.slide !== undefined) {
    return Number.isInteger(link.slide) && link.slide >= 1 && link.slide <= slideCount
      ? { slide: link.slide, ...tooltip }
      : undefined;
  }
  if (!link.url) return undefined;
  try {
    const url = new URL(link.url);
    return LINKABLE_SCHEMES.has(url.protocol) ? { url: url.href, ...tooltip } : undefined;
  } catch (error) {
    noteSuppressedError("artifact-export-pptx-links.keepableLink", error, "probe");
    return undefined;
  }
}

/** pptxgenjs's hyperlink option for a kept link. */
export function pptxHyperlink(link: DeckLink): PptxHyperlink {
  return {
    ...(link.slide === undefined ? (link.url ? { url: link.url } : {}) : { slide: link.slide }),
    ...(link.title ? { tooltip: link.title } : {})
  };
}

/**
 * Replaces the page's raw links on a slide's text runs (the cells of its native
 * tables included) and layers by the ones the deck keeps (see `keepableLink`).
 */
export function keepSlideLinks(
  text: DeckSlideText | null,
  layers: readonly SlideLayer[],
  slideCount: number,
  tables: readonly SlideTable[] = []
): void {
  const paragraphs = [
    ...(text?.boxes ?? []).flatMap((box) => box.paragraphs),
    ...tables.flatMap((table) => table.cells.flatMap((cell) => cell.paragraphs))
  ];
  for (const run of paragraphs.flatMap((paragraph) => paragraph.runs)) {
    const kept = keepableLink(run.link, slideCount);
    if (kept) run.link = kept;
    else delete run.link;
  }
  for (const layer of layers) {
    const kept = keepableLink(layer.link, slideCount);
    if (kept) layer.link = kept;
    else delete layer.link;
  }
}
