/**
 * Shell words as the shell itself reads them: quotes removed, backslashes
 * applied, `$'…'` decoded, `\<newline>` joined. `tokenizeSegment` shares the
 * same words; this view also says whether the shell would still rewrite a word
 * before running it (`$` / backtick expansion, globs, brace expansion): such a
 * word cannot be compared with a rule at all, only flagged. Text the parser
 * rejects reads as whitespace-separated words, flagged when they hold an
 * expansion character.
 */

import { looseWords, parseShell, type ShellWord } from "./shell-parse.js";
import { trimTrailing } from "../../utils/char-trim.js";

export type { ShellWord };

/** Split a segment into dequoted shell words, operators and redirects included. */
export function shellWords(segment: string): ShellWord[] {
  const parse = parseShell(segment);
  return parse.ok ? parse.words : looseWords(segment);
}

/** Short flags that make an interpreter run code from its own command line. */
const INLINE_CODE_FLAGS: Readonly<Record<string, string>> = {
  python: "c",
  py: "c",
  node: "ep",
  bun: "e",
  deno: "e",
  perl: "eE",
  ruby: "e",
  php: "r",
  bash: "c",
  sh: "c",
  zsh: "c",
  dash: "c"
};
const INLINE_CODE_LONG_FLAGS = new Set(["--eval", "--print", "--command"]);

/** True when `stage` runs the interpreter `word` on code spelled on its own command line. */
export function hasInlineCodeFlag(word: string, stage: string): boolean {
  const flags = INLINE_CODE_FLAGS[trimTrailing(word, "0123456789.")];
  if (flags === undefined) return false;
  const words = shellWords(stage).map((entry) => entry.text);
  const args = words.slice(
    words.findIndex((entry) => entry.split("/").pop()?.toLowerCase() === word) + 1
  );
  for (const arg of args) {
    if (!arg.startsWith("-")) return false;
    if (arg.startsWith("--")) {
      if (INLINE_CODE_LONG_FLAGS.has(arg.split("=")[0]!)) return true;
      continue;
    }
    if ([...arg.slice(1)].some((flag) => flags.includes(flag))) return true;
  }
  return false;
}
