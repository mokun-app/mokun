/**
 * The key a deck slide's picture is filed under: everything the picture is
 * drawn from. Besides the slide's own markup that is the page around the slides
 * (styles, scripts, the stage and root attributes) and the content of every
 * local file either loads, so a background set in the head or a picture written
 * after the markup gives the slide a new key. A slide that draws its place (a
 * stage-filled number, a CSS counter or a positional selector) is also keyed by
 * that place.
 */

import { contentKey, markupAssetDigests } from "./design-content-key.js";

const POSITION_DEPENDENT = /counter\(|:(?:nth|first|last)-/;
const NUMBERED = /\sdata-slide-number(?=[\s=/>])/;

/** @provenance design */
const KEY_HEX_DIGITS = 12;

export interface DeckSlideSource {
  /** The slide element's span in the page source. */
  start: number;
  end: number;
  /** Hash of the slide's own markup without its notes. */
  markupHash: string;
}

export function deckPictureKeys(
  html: string,
  folder: string,
  slides: readonly DeckSlideSource[]
): string[] {
  let around = "";
  let at = 0;
  for (const slide of slides) {
    around += html.slice(at, slide.start);
    at = slide.end;
  }
  around = (around + html.slice(at)).replace(/\s+/g, " ").trim();
  const page = contentKey([around, ...markupAssetDigests(around, folder)]);
  const positional = POSITION_DEPENDENT.test(around);
  return slides.map((slide, index) => {
    const markup = html.slice(slide.start, slide.end);
    const place = positional || NUMBERED.test(markup) ? String(index) : "";
    return contentKey([page, slide.markupHash, place, ...markupAssetDigests(markup, folder)]).slice(
      0,
      KEY_HEX_DIGITS
    );
  });
}
