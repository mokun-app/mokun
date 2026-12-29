/**
 * The presenter view of a deck page: the slides' titles and speaker notes
 * (`getDesignDeckNotes`), the key that moves the deck, the second frame that
 * previews the next slide and the elapsed clock. The deck stage numbers its
 * slides from 1 in the address hash and the page agent reports the shown one
 * zero-based (`contracts/design-preview-agent.json`). Pure and tolerant.
 */

import type { DesignPreviewDeckCommand } from "@mokun/runtime/design-preview-agent";
import { isRecord } from "./is-record.js";

export interface DesignDeckSlide {
  /** Zero-based position among the stage's slides. */
  index: number;
  title: string;
  notes: string;
  /** The slide's `data-slide-id`; "" when it has none. */
  id: string;
  /** The runtime's content hash of the slide; "" when absent. */
  hash: string;
  /** A canonical edit selector that selects exactly this slide; "" when the runtime names none. */
  selector: string;
  /** Still a slide of the copied starter: not written yet while a run writes. */
  starter?: boolean;
}

export interface DesignDeckPosition {
  index: number;
  total: number;
}

/** The slides of a `getDesignDeckNotes` answer, by index; malformed entries are left out. */
export function readDeckNotes(result: unknown): DesignDeckSlide[] {
  const list = isRecord(result) && Array.isArray(result.slides) ? result.slides : [];
  return list.flatMap((entry) =>
    isRecord(entry) && Number.isInteger(entry.index) && (entry.index as number) >= 0
      ? [
          {
            index: entry.index as number,
            title: typeof entry.title === "string" ? entry.title : "",
            notes: typeof entry.notes === "string" ? entry.notes : "",
            id: typeof entry.id === "string" ? entry.id : "",
            hash: typeof entry.hash === "string" ? entry.hash : "",
            selector: typeof entry.selector === "string" ? entry.selector : "",
            ...(entry.starter === true ? { starter: true } : {})
          }
        ]
      : []
  );
}

/** Whether a slide is still to be written: a starter's slide while a run writes the deck. */
export const isPendingSlide = (slide: DesignDeckSlide, generating: boolean): boolean =>
  generating && slide.starter === true;

/** The slides as the strip names them: one still to be written carries none of the starter's title. */
export function slidesAsWritten(
  slides: readonly DesignDeckSlide[],
  generating: boolean
): readonly DesignDeckSlide[] {
  return generating && slides.some((slide) => slide.starter)
    ? slides.map((slide) => (slide.starter ? { ...slide, title: "" } : slide))
    : slides;
}

/** Where the slide with this non-empty id sits in `slides`; null when the id is empty or gone. */
export function indexOfSlideId(slides: readonly DesignDeckSlide[], id: string): number | null {
  return id === "" ? null : (slides.find((slide) => slide.id === id)?.index ?? null);
}

export type SlideAnchor = Pick<DesignDeckSlide, "id" | "hash">;

/** Where the slide `anchor` named stands now: by its id, else (one without) by its picture hash. */
export function indexOfSlide(
  slides: readonly DesignDeckSlide[],
  anchor: SlideAnchor
): number | null {
  if (anchor.id !== "") return indexOfSlideId(slides, anchor.id);
  if (anchor.hash === "") return null;
  return slides.find((slide) => slide.hash === anchor.hash)?.index ?? null;
}

export function slideAt(
  slides: readonly DesignDeckSlide[],
  index: number | null
): DesignDeckSlide | null {
  return index === null ? null : (slides.find((slide) => slide.index === index) ?? null);
}

/** The deck command a key asks for in the presenter view; null leaves the key alone. */
export function deckKeyCommand(event: {
  key: string;
  shiftKey?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
}): DesignPreviewDeckCommand | null {
  if (event.altKey || event.ctrlKey || event.metaKey) return null;
  switch (event.key) {
    case "ArrowRight":
    case "PageDown":
      return { command: "next" };
    case "ArrowLeft":
    case "PageUp":
      return { command: "prev" };
    case " ":
    case "Spacebar":
      return { command: event.shiftKey ? "prev" : "next" };
    default:
      return null;
  }
}

/** The frame URL without an address hash. */
export function withoutHash(src: string): string {
  const cut = src.indexOf("#");
  return cut < 0 ? src : src.slice(0, cut);
}

/**
 * The next-slide preview's URL: the shown page's own URL with the hash of the
 * slide after `index` (the stage numbers from 1); null on the last slide.
 */
export function nextSlideSrc(src: string | null, deck: DesignDeckPosition | null): string | null {
  if (!src || !deck || deck.index + 1 >= deck.total) return null;
  return `${withoutHash(src)}#${deck.index + 2}`;
}

/** "4:07", or "1:02:09" past an hour. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const seconds = String(total % 60).padStart(2, "0");
  const minutes = Math.floor(total / 60) % 60;
  const hours = Math.floor(total / 3600);
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
}
