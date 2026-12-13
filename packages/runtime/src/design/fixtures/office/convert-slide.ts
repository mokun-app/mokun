import {
  convertSlideToHtml,
  type ResolvedMedia,
  type SlideHtml
} from "../../office-slide-html/index.js";
import { openSlideDeck, type DeckSpec } from "./build-slide-deck.js";

/** Color tokens of the invented "Harbor Light" design system the tests convert for. */
export const HARBOR_TOKENS = [
  { name: "accent", value: "#D9480F" },
  { name: "ink", value: "#14202B" }
];

/** Builds the deck and converts its first slide. */
export async function convertDeck(
  spec: DeckSpec,
  options: {
    media?: (part: string) => string | ResolvedMedia | undefined;
    fonts?: { display?: string; body?: string };
  } = {}
): Promise<SlideHtml> {
  const { pkg, structure } = await openSlideDeck(spec);
  return convertSlideToHtml(pkg, "ppt/slides/slide1.xml", {
    structure,
    tokens: HARBOR_TOKENS,
    media: options.media ?? (() => undefined),
    ...(options.fonts ? { fonts: options.fonts } : {})
  });
}
