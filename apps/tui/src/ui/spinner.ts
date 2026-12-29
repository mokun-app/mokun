/** The marks of work in progress. */

import { graphemeClusters } from "../../../../packages/runtime/src/utils/text-segmentation.js";

import { paint } from "./theme.js";

const FRAMES = [..."⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"];
/** How long one frame of the spinner stands. @provenance design */
export const FRAME_MS = 80;

export const spinner = (now: number): string =>
  paint.brand(FRAMES[Math.floor(now / FRAME_MS) % FRAMES.length]!);

/** Letters the light crosses per second, and how many it leaves dark between two passes. @provenance design */
const SHIMMER = { speed: 22, rest: 14 };

/** Text that waits: a soft light runs through it, and stands still where colours are unknown. */
export function shimmer(text: string, now: number): string {
  const letters = graphemeClusters(text);
  const reach = paint.sheen.length;
  const cycle = letters.length + 2 * reach + SHIMMER.rest;
  const light = ((now / 1000) * SHIMMER.speed) % cycle;
  return letters
    .map((letter, at) => {
      const level = reach - 1 - Math.floor(Math.abs(at + reach - light));
      return level < 0 ? paint.muted(letter) : paint.sheen[level]!(letter);
    })
    .join("");
}

/** A waiting line outside the screen, on a stream of its own; the result takes it away again. */
export function spinOn(stream: NodeJS.WriteStream, text: string): () => void {
  if (!stream.isTTY) {
    stream.write(`${text}\n`);
    return () => {};
  }
  const draw = () => stream.write(`\r${spinner(Date.now())} ${paint.muted(text)}`);
  draw();
  const clock = setInterval(draw, FRAME_MS);
  return () => {
    clearInterval(clock);
    stream.write("\r\u001b[2K");
  };
}

/** The mark of what happens now: it turns while the run works and rests while it waits for the person. */
export const liveMark = (waiting: boolean, now: number): string =>
  waiting ? paint.warning("●") : spinner(now);
