/** The mark of work in progress. */

import { paint } from "./theme.js";

const FRAMES = [..."⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"];
/** How long one frame of the spinner stands. @provenance design */
export const FRAME_MS = 120;

export const spinner = (now: number): string =>
  paint.brand(FRAMES[Math.floor(now / FRAME_MS) % FRAMES.length]!);

/** The mark of what happens now: it turns while the run works and rests while it waits for the person. */
export const liveMark = (waiting: boolean, now: number): string =>
  waiting ? paint.warning("●") : spinner(now);
