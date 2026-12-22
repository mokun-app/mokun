/**
 * Runs of given characters cut from the ends of text. `/[.,;]+$/` and
 * `/^-+|-+$/g` restart at every character of a run that does not end the text
 * and scan the run again, so a page with 50,000 commas blocks the event loop
 * for a second; lint refuses such a regex. A run is made of UTF-16 units from
 * `chars` (a string of them, or a test such as a one-character Unicode class);
 * with `whiteSpace` set, white space (as `\s`) belongs to it too. White space
 * alone has `trimEnd()` / `trimStart()` / `trim()`.
 */

/** The characters a run is made of: a string of them, or a test of one UTF-16 unit. */
export type RunChars = string | ((unit: string) => boolean);

const WHITE_SPACE_UNIT = /\s/;

const inRun = (unit: string, chars: RunChars, whiteSpace: boolean): boolean =>
  (typeof chars === "string" ? chars.includes(unit) : chars(unit)) ||
  (whiteSpace && WHITE_SPACE_UNIT.test(unit));

/** `text` without its trailing run of `chars`. */
export function trimTrailing(text: string, chars: RunChars, whiteSpace = false): string {
  let end = text.length;
  while (end > 0 && inRun(text[end - 1]!, chars, whiteSpace)) end--;
  return text.slice(0, end);
}

/** `text` without its leading run of `chars`. */
export function trimLeading(text: string, chars: RunChars, whiteSpace = false): string {
  let start = 0;
  while (start < text.length && inRun(text[start]!, chars, whiteSpace)) start++;
  return text.slice(start);
}

/** `text` without the runs of `chars` at both ends. */
export function trimEnds(text: string, chars: RunChars, whiteSpace = false): string {
  return trimLeading(trimTrailing(text, chars, whiteSpace), chars, whiteSpace);
}
