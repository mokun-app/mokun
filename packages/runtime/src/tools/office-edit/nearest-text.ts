/**
 * "Not found" hints for office edit ops: the text of the document that the
 * model most likely meant, quoted with the document's own bytes. A miss is
 * mostly a different quote, a non-breaking space, another case, or a phrase
 * that crosses a paragraph break — the model cannot see any of them in the
 * read view and otherwise repeats the same `find`.
 */

import { foldForMatchWithMap } from "../../utils/text-segmentation.js";
import { truncate } from "../../utils/text-utils.js";

/** One paragraph (docx) or text paragraph on a slide (pptx). */
export interface TextPart {
  /** Where the model finds it again, e.g. `paragraph 4` or `slide 2`. */
  label: string;
  /** Parts of one group are neighbours a phrase can run across (one document part, one slide). */
  group: string;
  text: string;
}

export type NearestText =
  | { kind: "text"; text: string; label: string }
  | { kind: "spans"; from: string; to: string };

/**
 * Bigram Dice coefficient from which a window of text counts as the one the
 * model meant; unrelated sentences of one language score well below it.
 * @provenance design
 */
const SIMILARITY_FLOOR = 0.6;
/**
 * Folded characters scanned per miss, so a very large document never makes a
 * failed op slow.
 * @provenance cap
 */
const SCAN_CAP_CHARS = 400_000;
/** @provenance cap */
const QUOTED_TEXT_MAX_CHARS = 160;

interface Folded {
  text: string;
  /** Raw index of each folded unit, and `raw.length` after the last. */
  rawAt: number[];
}

const SINGLE_QUOTES = /[‘’‚‛′‵´`]/;
const DOUBLE_QUOTES = /[“”„‟″‶«»]/;
const DASHES = /[‐-―−]/;

/** {@link foldForMatchWithMap} plus the folds a reader cannot see: quote and dash style, any whitespace, invisible format marks. */
function fold(raw: string): Folded {
  const { folded, rawAt } = foldForMatchWithMap(raw);
  const text: string[] = [];
  const at: number[] = [];
  for (let i = 0; i < folded.length; i += 1) {
    const c = folded[i]!;
    let out = c;
    if (SINGLE_QUOTES.test(c)) out = "'";
    else if (DOUBLE_QUOTES.test(c)) out = '"';
    else if (DASHES.test(c)) out = "-";
    else if (/\p{Cf}/u.test(c)) continue;
    else if (/\s/u.test(c)) {
      if (text.length === 0 || text[text.length - 1] === " ") continue;
      out = " ";
    }
    text.push(out);
    at.push(rawAt[i]!);
  }
  if (text[text.length - 1] === " ") {
    text.pop();
    at.pop();
  }
  at.push(raw.length);
  return { text: text.join(""), rawAt: at };
}

function bigrams(text: string, from: number, to: number): string[] {
  const out: string[] = [];
  for (let i = from; i + 1 < to; i += 1) out.push(text.slice(i, i + 2));
  return out;
}

/** Best Dice score of `needle` against a window of `text` as long as the needle, and where it starts. */
function bestWindow(
  text: string,
  needle: string,
  needleGrams: Map<string, number>
): { score: number; start: number; length: number } | null {
  const length = Math.min(needle.length, text.length);
  if (length < 2) return null;
  const total = needle.length - 1 + (length - 1);
  const window = new Map<string, number>();
  let overlap = 0;
  const add = (gram: string): void => {
    const have = window.get(gram) ?? 0;
    if (have < (needleGrams.get(gram) ?? 0)) overlap += 1;
    window.set(gram, have + 1);
  };
  const remove = (gram: string): void => {
    const have = window.get(gram) ?? 0;
    window.set(gram, have - 1);
    if (have <= (needleGrams.get(gram) ?? 0)) overlap -= 1;
  };
  for (const gram of bigrams(text, 0, length)) add(gram);
  let best = { score: (2 * overlap) / total, start: 0, length };
  for (let start = 1; start + length <= text.length; start += 1) {
    remove(text.slice(start - 1, start + 1));
    add(text.slice(start + length - 2, start + length));
    const score = (2 * overlap) / total;
    if (score > best.score) best = { score, start, length };
  }
  return best;
}

/** `phrase` as the document spells it — the raw bytes behind folded units `[start, end)`. */
function rawSlice(raw: string, folded: Folded, start: number, end: number): string {
  return raw.slice(folded.rawAt[start], folded.rawAt[end]);
}

/**
 * The text of `parts` closest to `needle`: the same words in other spelling
 * (quotes, spaces, case), else the phrase running across a paragraph break,
 * else the most similar window. Null when nothing is reasonably close.
 */
export function nearestText(parts: TextPart[], needle: string): NearestText | null {
  const target = fold(needle).text;
  if (!target) return null;
  const foldedParts: Folded[] = [];
  let scanned = 0;
  for (const part of parts) {
    scanned += part.text.length;
    if (scanned > SCAN_CAP_CHARS) break;
    foldedParts.push(fold(part.text));
  }

  for (const [i, folded] of foldedParts.entries()) {
    const hit = folded.text.indexOf(target);
    if (hit < 0) continue;
    const text = rawSlice(parts[i]!.text, folded, hit, hit + target.length);
    return text === needle ? null : { kind: "text", text, label: parts[i]!.label };
  }

  const spans = findAcrossParts(parts, foldedParts, target);
  if (spans) return spans;

  const needleGrams = new Map<string, number>();
  for (const gram of bigrams(target, 0, target.length))
    needleGrams.set(gram, (needleGrams.get(gram) ?? 0) + 1);
  let best: { score: number; label: string; text: string } | null = null;
  for (const [i, folded] of foldedParts.entries()) {
    const found = bestWindow(folded.text, target, needleGrams);
    if (!found || found.score < SIMILARITY_FLOOR || (best && found.score <= best.score)) continue;
    best = {
      score: found.score,
      label: parts[i]!.label,
      text: rawSlice(parts[i]!.text, folded, found.start, found.start + found.length)
    };
  }
  return best ? { kind: "text", text: best.text, label: best.label } : null;
}

function findAcrossParts(
  parts: TextPart[],
  foldedParts: Folded[],
  target: string
): NearestText | null {
  let i = 0;
  while (i < foldedParts.length) {
    let end = i;
    while (end + 1 < foldedParts.length && parts[end + 1]!.group === parts[i]!.group) end += 1;
    const spans: Array<{ index: number; start: number }> = [];
    let joined = "";
    for (let p = i; p <= end; p += 1) {
      if (!foldedParts[p]!.text) continue;
      if (joined) joined += " ";
      spans.push({ index: p, start: joined.length });
      joined += foldedParts[p]!.text;
    }
    const hit = joined.indexOf(target);
    if (hit >= 0) {
      const first = [...spans].reverse().find((s) => s.start <= hit)!;
      const last = [...spans].reverse().find((s) => s.start <= hit + target.length - 1)!;
      if (first.index !== last.index)
        return { kind: "spans", from: parts[first.index]!.label, to: parts[last.index]!.label };
    }
    i = end + 1;
  }
  return null;
}

/** The sentence appended to a miss message; empty when there is nothing helpful to say. */
export function missHint(parts: TextPart[], needle: string): string {
  const near = nearestText(parts, needle);
  if (!near) return "";
  if (near.kind === "spans")
    return ` — the phrase runs across a paragraph break (from ${near.from} to ${near.to}); one op matches inside one paragraph, so send one op per paragraph`;
  return ` — closest text: "${truncate(near.text, QUOTED_TEXT_MAX_CHARS, "…")}" (${near.label})`;
}
