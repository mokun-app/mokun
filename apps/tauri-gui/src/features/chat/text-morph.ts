/**
 * A line of text replaced in place, split for the `slide` motion (`contracts/motion.json`): the words
 * equal at both ends stay put, the middle leaves and the new middle arrives. `prefix + leaving + suffix`
 * is the old text and `prefix + entering + suffix` the new one, exactly as written
 * (`contracts/text-morph.json`; MokunGUIKit `TextMorphSplit` is the Swift side).
 */
export interface TextMorphSplit {
  prefix: string;
  leaving: string;
  entering: string;
  suffix: string;
}

/** Runs of whitespace and runs of everything else, in order; joined they give the text back. */
export function textMorphTokens(text: string): string[] {
  return text.match(/\s+|\S+/gu) ?? [];
}

/** `keep` false swaps the whole line (a live line that settles, or the other way round). */
export function splitTextMorph(previous: string, next: string, keep = true): TextMorphSplit {
  if (previous === next) return { prefix: next, leaving: "", entering: "", suffix: "" };
  if (!keep) return { prefix: "", leaving: previous, entering: next, suffix: "" };
  const before = textMorphTokens(previous);
  const after = textMorphTokens(next);
  let head = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) head += 1;
  let tail = 0;
  while (
    tail < before.length - head &&
    tail < after.length - head &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  )
    tail += 1;
  return {
    prefix: before.slice(0, head).join(""),
    leaving: before.slice(head, before.length - tail).join(""),
    entering: after.slice(head, after.length - tail).join(""),
    suffix: before.slice(before.length - tail).join("")
  };
}
