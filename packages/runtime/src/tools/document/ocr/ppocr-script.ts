/**
 * Script choice for a page that comes without a language hint: the largest text boxes are read by every bundled
 * recognizer and the script whose reading is the most confident wins — but only past a margin over Latin, the
 * default every other recognizer can also read (they share its alphabet), so Latin text never flips on noise.
 */

import type { PpocrScript } from "./ppocr.js";

/** Candidate order: Latin first — the prior a challenger has to beat. English-only text is a hint, never a detection. */
export const DETECTABLE_SCRIPTS: readonly PpocrScript[] = [
  "latin",
  "eslav",
  "greek",
  "arabic",
  "hindi",
  "tamil",
  "telugu",
  "thai",
  "korean",
  "chinese"
];

/**
 * Largest boxes (by area) each recognizer reads. Measured on 72 rendered five-line pages (22 languages, three font
 * sizes): the lowest gain of the right script over Latin on non-Latin pages is 0.085 with 3 boxes, 0.057 with 4 and
 * 0.175 with 5 (Ukrainian and Greek are the low end, where Latin reads a few look-alike glyphs).
 * @provenance measured
 */
export const SCRIPT_SAMPLE_BOXES = 5;

/**
 * Mean confidence (an unread box counts 0) a challenger must exceed Latin by. Measured with 5 boxes: the best
 * challenger's gain over Latin on Latin-script pages is -0.017 to 0.017 (24 pages: German, French, Spanish, Polish,
 * Turkish, Vietnamese, English, invoice numbers) and 0.175 to 0.976 on non-Latin pages (45 pages, lowest Greek and
 * Ukrainian). On 12 held-out pages (serif and monospace, grey on paper, blur, skew, JPEG q55) the Latin pages stay at
 * -0.05 to -0.013 and the lowest non-Latin gain is 0.088 (Bulgarian). The winner's lead over the runner-up is 0.17-0.40
 * for Arabic, Devanagari, Tamil, Telugu, Thai, Korean and 0.22-0.45 for Chinese/Japanese, but only 0.05-0.12 for
 * Cyrillic and 0.08-0.13 for Greek. 0.06 sits between the noise ceiling and the
 * signal floor.
 * @provenance measured
 */
export const SCRIPT_SWITCH_MARGIN = 0.06;

export interface ScriptScore {
  script: PpocrScript;
  /** Mean recognition confidence over the sampled boxes; a box the recognizer read nothing from counts 0. */
  score: number;
}

/** The first entry is the prior; another script replaces it only when it scores at least `SCRIPT_SWITCH_MARGIN` higher. */
export function pickScript(scores: readonly ScriptScore[]): PpocrScript {
  const [prior, ...challengers] = scores;
  if (!prior) return "latin";
  let best = prior;
  for (const challenger of challengers) if (challenger.score > best.score) best = challenger;
  return best !== prior && best.score - prior.score >= SCRIPT_SWITCH_MARGIN
    ? best.script
    : prior.script;
}

/** The boxes that decide the script: the largest ones, where a recognizer has the most text to be right or wrong about. */
export function sampleBoxes<T extends { w: number; h: number }>(boxes: readonly T[]): T[] {
  return [...boxes].sort((a, b) => b.w * b.h - a.w * a.h).slice(0, SCRIPT_SAMPLE_BOXES);
}
