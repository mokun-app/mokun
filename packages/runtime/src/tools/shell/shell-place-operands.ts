/**
 * Which words of an inspect-only command can name a file or folder: a search
 * pattern, a line count and what `echo` prints cannot.
 */

import type { ShellWord } from "../../sandbox/shell/shell-words.js";
import type { ShellInvocation } from "./shell-read-only.js";

const REDIRECT_PREFIX_RE = /^\d*[<>]+&?/;
const SEARCH_COUNT_FLAG = /^-[A-Za-z]*[ABCm]$/;
const LINE_COUNT_FLAG = /^-[A-Za-z]*[nc]$/;

/** Short flags whose next word is a number, never a file. */
const COUNT_FLAGS: Readonly<Record<string, RegExp>> = {
  grep: SEARCH_COUNT_FLAG,
  egrep: SEARCH_COUNT_FLAG,
  fgrep: SEARCH_COUNT_FLAG,
  rg: SEARCH_COUNT_FLAG,
  head: LINE_COUNT_FLAG,
  tail: LINE_COUNT_FLAG
};
/** Tools whose first operand is a search pattern. */
const PATTERN_FIRST = new Set(["grep", "egrep", "fgrep", "rg"]);
/** Tools that read standard input where no file is named. */
const STDIN_READERS = new Set(["cat", "head", "tail", "wc", "grep", "egrep", "fgrep"]);
const RECURSIVE_FLAG = /^-[A-Za-z]*[rR]|^--(?:recursive|dereference)|^-d|^--directories/;

/** `echo` prints its words and `pwd` the current folder: neither reads a file. */
export function readsNoPlace(call: ShellInvocation): boolean {
  return call.name === "pwd" || call.name === "echo";
}

/** Without an operand the command reads its standard input, not the folder it runs in. */
export function readsStdinWithoutOperand(call: ShellInvocation): boolean {
  return STDIN_READERS.has(call.name) && !call.args.some((arg) => RECURSIVE_FLAG.test(arg));
}

/**
 * The search pattern among `words`, or -1 where it is not certain which word it
 * is: given by an option (`-e`, `-f`), behind `--`, after a redirect, or a glob
 * the shell replaces with file names.
 */
function patternIndex(words: readonly ShellWord[]): number {
  if (words.some(({ text }) => text === "--" || /^-[^-]*[ef]|^--(?:re|fi)/.test(text))) return -1;
  const first = words.findIndex(({ text }) => !text.startsWith("-"));
  const word = words[first];
  return word && !word.expands && !REDIRECT_PREFIX_RE.test(word.text) ? first : -1;
}

/** The words of a call that may name a place. */
export function placeWords(call: ShellInvocation): ShellWord[] {
  const count = COUNT_FLAGS[call.name];
  const words = call.argWords.filter(
    ({ text }, i) =>
      !(count && /^[+-]?\d+$/.test(text) && count.test(call.argWords[i - 1]?.text ?? ""))
  );
  if (!PATTERN_FIRST.has(call.name)) return words;
  const pattern = patternIndex(words);
  return words.filter((_, i) => i !== pattern);
}

/**
 * Short flags that make a reader follow symlinks or walk into them. A tool not
 * listed is judged by every letter that does so in any of them.
 */
const LINK_FLAGS: Readonly<Record<string, RegExp>> = {
  grep: /[RSO]/,
  egrep: /[RSO]/,
  fgrep: /[RSO]/,
  ls: /[LH]/,
  tree: /l/
};
const ANY_LINK_FLAG = /[RLH]/;

/** A link inside the folder may point anywhere, so a line that follows links is not proven. */
export function followsLinks(command: string, arg: string): boolean {
  if (/^--(?:dereference|follow)/.test(arg)) return true;
  if (!/^-[A-Za-z]/.test(arg)) return false;
  return (LINK_FLAGS[command] ?? ANY_LINK_FLAG).test(arg.slice(1).split("=")[0]!);
}

/**
 * The path an argument may name: an operand, the value of `--opt=value`, a
 * redirect target, or a short option's attached value (`-f/etc/hosts`); a bare
 * flag names none.
 */
export function operandPath(arg: string): string | undefined {
  if (!arg.startsWith("-")) return arg.replace(REDIRECT_PREFIX_RE, "");
  if (arg.includes("=")) return arg.slice(arg.indexOf("=") + 1);
  if (!arg.startsWith("--") && arg.length > 2 && /[/~.]/.test(arg.slice(2))) return arg.slice(2);
  return undefined;
}
