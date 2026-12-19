/**
 * How one beat shows its thought. Shown text never vanishes by itself: it only changes height.
 * `window` is the long stretch a thought streams into (also the newest thought of a live turn
 * while its tools run), `tail` the last two lines of every other finished thought, `full` the
 * whole markdown thought, `hidden` the compact density's thought behind its small control.
 * The reader's click on a beat (`open`) always wins over the density.
 */

import type { ToolDensity } from "./chat-appearance-prefs.js";
import { plainReasoning } from "./LiveThoughtWindow.js";

export type ThoughtMode = "hidden" | "window" | "tail" | "full";

/**
 * Lines of the streaming thought window.
 * @provenance design
 */
export const THOUGHT_WINDOW_LINES = 8;
/**
 * Lines a finished thought keeps (its last ones).
 * @provenance design
 */
export const THOUGHT_TAIL_LINES = 2;

export function thoughtMode({
  density,
  windowed,
  open
}: {
  density: ToolDensity;
  /** The thought streams, or it is the newest one of a live turn. */
  windowed: boolean;
  /** The reader's choice for this beat; null = none yet. */
  open: boolean | null;
}): ThoughtMode {
  if (open === true) return "full";
  const resting: ThoughtMode = windowed ? "window" : "tail";
  if (open === false) return density === "compact" ? "hidden" : resting;
  if (density === "compact") return "hidden";
  return density === "detailed" && !windowed ? "full" : resting;
}

const ELLIPSIS = "\u2026";

/** A thought as one paragraph of plain words: markdown marks dropped, paragraph breaks folded into spaces. */
export function foldThought(text: string): string {
  return plainReasoning(text).split(/\s+/u).filter(Boolean).join(" ");
}

/**
 * The end of a folded thought that fits its tail: the whole thought when it fits, else its rest from
 * the earliest sentence that still fits, so it reads as whole sentences; only when the last sentence
 * alone is too long, the most words from its end behind "…". Sentences are the platform's (ICU)
 * boundaries, in any language. Fewer words always fit when more do, so each start is found by halving.
 */
export function thoughtTail(folded: string, fits: (candidate: string) => boolean): string {
  if (!folded || fits(folded)) return folded;
  const sentences = sentenceStarts(folded);
  let lowSentence = 1;
  let highSentence = sentences.length - 1;
  let fromSentence: string | null = null;
  while (lowSentence <= highSentence) {
    const pick = (lowSentence + highSentence) >> 1;
    const candidate = folded.slice(sentences[pick]).trim();
    if (fits(candidate)) {
      fromSentence = candidate;
      highSentence = pick - 1;
    } else {
      lowSentence = pick + 1;
    }
  }
  if (fromSentence) return fromSentence;
  const words = folded.split(" ");
  let low = 1;
  let high = words.length - 1;
  let best = `${ELLIPSIS}${words[words.length - 1] ?? ""}`;
  while (low <= high) {
    const start = (low + high) >> 1;
    const candidate = `${ELLIPSIS}${words.slice(start).join(" ")}`;
    if (fits(candidate)) {
      best = candidate;
      high = start - 1;
    } else {
      low = start + 1;
    }
  }
  return best;
}

/** Where each sentence of `text` starts (UTF-16 indices), by the platform's sentence boundaries. */
function sentenceStarts(text: string): number[] {
  return [...new Intl.Segmenter(undefined, { granularity: "sentence" }).segment(text)].map(
    (segment) => segment.index
  );
}

/** The click on a beat's thought: full opens, anything else goes back to automatic. */
export function toggledThought(mode: ThoughtMode): boolean {
  return mode !== "full";
}
