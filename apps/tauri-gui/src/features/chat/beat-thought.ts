/**
 * How one beat shows its thought. Shown text never vanishes by itself: it only changes height.
 * `window` is the long stretch a thought streams into (also the newest thought of a live turn
 * while its tools run), `tail` the last two lines of every other finished thought, `full` the
 * whole markdown thought, `hidden` the compact density's thought behind its small control.
 * The reader's click on a beat (`open`) always wins over the density.
 */

import type { ToolDensity } from "./chat-appearance-prefs.js";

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

/** The click on a beat's thought: full opens, anything else goes back to automatic. */
export function toggledThought(mode: ThoughtMode): boolean {
  return mode !== "full";
}
