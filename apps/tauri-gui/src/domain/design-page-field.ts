/**
 * What the Design preview bar's page field shows beside the page's name, by page kind: a deck
 * names the shown slide and where it sits among the slides (with the steps the ends allow), a film
 * the scene it is in and the time. Pure; the words are the bar's.
 */

import { formatMotionTime, motionSceneNumber, type DesignMotionState } from "./design-motion.js";
import { slideAt, type DesignDeckPosition, type DesignDeckSlide } from "./design-presenter.js";

export type PageFieldTrail =
  | { kind: "deck"; current: number; total: number; canPrev: boolean; canNext: boolean }
  | { kind: "film"; scene: { current: number; total: number } | null; time: string };

export interface PageFieldFacts {
  /** The slide's title on a deck page that knows it, else the page's label. */
  title: string;
  trail: PageFieldTrail | null;
}

export function pageFieldFacts(input: {
  label: string;
  deck: DesignDeckPosition | null;
  slides: readonly DesignDeckSlide[];
  motion: DesignMotionState | null;
}): PageFieldFacts {
  const { label, deck, motion } = input;
  if (deck) {
    const title = slideAt(input.slides, deck.index)?.title.trim() ?? "";
    return {
      title: title === "" ? label : title,
      trail: {
        kind: "deck",
        current: deck.index + 1,
        total: deck.total,
        canPrev: deck.index > 0,
        canNext: deck.index + 1 < deck.total
      }
    };
  }
  if (motion) {
    const current = motionSceneNumber(motion, motion.time);
    return {
      title: label,
      trail: {
        kind: "film",
        scene: current === null ? null : { current, total: motion.scenes.length },
        time: formatMotionTime(motion.time)
      }
    };
  }
  return { title: label, trail: null };
}
