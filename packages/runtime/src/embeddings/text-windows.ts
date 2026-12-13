/**
 * Overlapping text windows for embedding long text as several vectors.
 *
 * One vector per text dilutes a short passage inside a long one, and the
 * embedder reads a bounded span anyway. Windows keep every sentence whole (a
 * line or sentence far over the window is cut on a grapheme boundary), are
 * sized in Latin-character equivalents so a budget calibrated on Latin text
 * holds in any script, and repeat the last `overlap` of one window at the start
 * of the next so a sentence on a window boundary is complete in one of them.
 */

import {
  graphemeCutIndex,
  latinEquivalentCutIndex,
  latinEquivalentLength,
  splitSentences
} from "../utils/text-segmentation.js";

export interface TextWindowSpec {
  /** Window size in Latin-character equivalents. */
  size: number;
  /** Trailing span of one window repeated at the start of the next (Latin equivalents). */
  overlap: number;
  /** Upper bound on the returned windows; a longer text gets larger windows instead. */
  maxWindows: number;
}

interface Unit {
  text: string;
  cost: number;
  /** Separator that follows this unit inside a window. */
  sep: " " | "\n";
}

function splitUnits(text: string, size: number): Unit[] {
  const units: Unit[] = [];
  for (const line of text.split(/\r?\n/u)) {
    const sentences = splitSentences(line);
    sentences.forEach((sentence, index) => {
      let rest = sentence;
      while (rest) {
        // Every Latin-equivalent unit is at most two UTF-16 units, so this head always holds a full window.
        const head = rest.slice(0, graphemeCutIndex(rest, size * 2 + 2));
        const piece = head.slice(0, latinEquivalentCutIndex(head, size) || head.length);
        rest = rest.slice(piece.length);
        const last = index === sentences.length - 1 && !rest;
        units.push({ text: piece, cost: latinEquivalentLength(piece), sep: last ? "\n" : " " });
      }
    });
  }
  return units;
}

/** Greedy packing of `units` into windows of at most `size`, each starting `overlap` back from the previous end. */
function packWindows(units: Unit[], size: number, overlap: number): string[] {
  const windows: string[] = [];
  let start = 0;
  while (start < units.length) {
    let end = start;
    let cost = 0;
    while (end < units.length && (end === start || cost + units[end]!.cost <= size)) {
      cost += units[end]!.cost;
      end++;
    }
    let body = "";
    for (let i = start; i < end; i++) body += units[i]!.text + (i < end - 1 ? units[i]!.sep : "");
    windows.push(body);
    if (end >= units.length) break;
    let next = end;
    let carried = 0;
    while (next - 1 > start && carried + units[next - 1]!.cost <= overlap) {
      carried += units[next - 1]!.cost;
      next--;
    }
    start = next;
  }
  return windows;
}

/**
 * The windows of `text` per `spec`: the whole text is covered, deterministically.
 * A text that would need more than `spec.maxWindows` gets proportionally larger
 * windows rather than gaps — coarser, never blind.
 */
export function overlappingWindows(text: string, spec: TextWindowSpec): string[] {
  const units = splitUnits(text, spec.size);
  let size = spec.size;
  for (;;) {
    const windows = packWindows(units, size, Math.round((spec.overlap * size) / spec.size));
    if (windows.length <= spec.maxWindows || windows.length <= 1) return windows;
    size = Math.ceil(size * 1.25);
  }
}
