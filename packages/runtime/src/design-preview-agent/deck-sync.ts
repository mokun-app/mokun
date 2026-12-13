/**
 * The agent's view of a deck page (`design-pack/parts/deck-stage.html`): which
 * slide the stage shows and how to move it. Read from the DOM the stage
 * maintains (`data-current` on the shown slide) and driven through the
 * address hash it already follows, so it works from a content world that
 * cannot reach the page's own `window.mokunDeck`.
 */

import type { DesignPreviewDeckCommand } from "./protocol.js";

export interface DeckPosition {
  /** Zero-based index of the shown slide. */
  index: number;
  total: number;
}

function stageSlides(doc: Document): Element[] {
  const stage = doc.querySelector("[data-deck]");
  return stage ? [...stage.children].filter((el) => el.hasAttribute("data-slide")) : [];
}

/** The shown slide of the page's stage; null for a page without a running stage. */
export function readDeckPosition(doc: Document): DeckPosition | null {
  const slides = stageSlides(doc);
  const index = slides.findIndex((el) => el.hasAttribute("data-current"));
  return index < 0 ? null : { index, total: slides.length };
}

/** The zero-based slide a command asks for, clamped to the deck. */
export function deckCommandTarget(command: DesignPreviewDeckCommand, at: DeckPosition): number {
  const wanted =
    command.command === "next"
      ? at.index + 1
      : command.command === "prev"
        ? at.index - 1
        : command.index;
  return Math.max(0, Math.min(at.total - 1, wanted));
}

/** Show another slide: the stage listens to `hashchange` and numbers slides from 1. */
export function moveDeck(win: Window, command: DesignPreviewDeckCommand): void {
  const at = readDeckPosition(win.document);
  if (!at) return;
  const target = deckCommandTarget(command, at);
  if (target !== at.index) win.location.hash = `#${target + 1}`;
}
