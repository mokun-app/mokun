/** What a browser step card says about itself, from the runtime's card facts (`BrowserStepCardView`). */

import type { BrowserStepCardView } from "../../domain/presentation-browser-step.js";
import { trimTrailing } from "../../domain/char-trim.js";

/** The step the card is busy with: the first running one, else the last. */
export function currentBrowserStep(card: BrowserStepCardView): number {
  const running = card.steps.findIndex(
    (step) => step.phase === "running" || step.phase === "pending"
  );
  return running >= 0 ? running : card.steps.length - 1;
}

/** The page's host and its path ("" for the root), from the address the card opens or the runtime's host. */
export function cardWhere(card: BrowserStepCardView): { host: string; path: string } {
  try {
    const url = new URL(card.show?.url ?? "");
    return { host: url.host, path: trimTrailing(url.pathname, "/") + url.search };
  } catch {
    return { host: card.host ?? "", path: "" };
  }
}

/** A step label opens its line with a capital where the script has one. */
export function sentenceCase(text: string): string {
  const first = [...text][0];
  return first ? first.toLocaleUpperCase() + text.slice(first.length) : text;
}
