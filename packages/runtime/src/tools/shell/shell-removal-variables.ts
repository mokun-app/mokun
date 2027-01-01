/**
 * What a variable of a command line names, for the removal proof: a script that cleans up
 * deletes `"$dir"`, not the folder's spelling.
 *
 * Read from structure, failing closed. A name counts only when the line sets it once, in a
 * statement of its own that always runs, and mentions it nowhere else but to read it: a second
 * assignment, `read`, `for`, `export`, `unset` and arithmetic all spell the bare name again.
 * What evaluates text or replaces a program (`eval`, a function, `PATH=`) ends the proof.
 */

import type { ShellParse, ShellUnit, ShellWord } from "../../sandbox/shell/shell-parse.js";

/** Builtins that move the shell without a `cd`, change how `cd` reads its operand, or run text the parser did not list. */
export const ENDS_PROOF = new Set(
  "pushd popd chdir source . eval exec builtin command setopt unsetopt set emulate alias autoload trap".split(
    " "
  )
);

export type NamedValue =
  | { kind: "literal"; text: string }
  /** A folder `mktemp` made for this line; empty, and so nothing, where it failed. */
  | { kind: "fresh-folder" };

const ASSIGNMENT = /^([A-Za-z_]\w*)=(.*)$/s;
/** A template always ends in a name nobody had, so the folder is new wherever it lies. */
const FRESH_FOLDER = /^"?\$\(mktemp -d(?: -t [\w.-]+| [\w./-]*X{3,})?\)"?$/;
/** One variable, and after it at most a literal rest of the path: `$d`, `"${d}"`, `$d/out`, `"$d/a.db"`, `"$d"/out`. */
const REFERENCE =
  /^("?)\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*)\})(?:\1((?:[./-][\w./-]*)?)|((?:[./-][\w./-]*)?)\1)$/;
/** A value no shell splits or expands, so the variable may stand without quotes. */
const PLAIN_VALUE = /^[\w./-]+$/;
/** Names the shell itself reads, zsh's tied arrays included: setting one changes what later words mean. */
const SHELL_OWN = /^(?:PATH|HOME|CDPATH|IFS|ENV|BASH_ENV|ZDOTDIR|TMPDIR|path|cdpath|fpath|argv)$/;

const setsShellOwn = (word: ShellWord): boolean =>
  word.role === "assign" && SHELL_OWN.test(ASSIGNMENT.exec(word.text)?.[1] ?? "PATH");

/** `set -e`, `set +e`, `set -euo pipefail`: how the line stops, not where it is or what its words mean. */
export function isStrictMode({ words }: ShellUnit): boolean {
  const [name, flags, ...more] = words;
  return (
    name?.role === "name" &&
    name.text === "set" &&
    words.every((word) => !word.expands) &&
    ((/^[-+][eux]+$/.test(flags?.text ?? "") && more.length === 0) ||
      (/^[-+][eux]*o$/.test(flags?.text ?? "") && more.map((w) => w.text).join() === "pipefail"))
  );
}

/** The statement only gives names of its own a value; it runs nothing and the shell reads none of them. */
export function isPlainAssignment(unit: ShellUnit): boolean {
  return (
    unit.words.length > 0 &&
    unit.words.every((word) => word.role === "assign" && !setsShellOwn(word))
  );
}

/** The statement runs whatever came before it did, and in this shell rather than a pipe's or the background's. */
export function alwaysRunsHere(units: readonly ShellUnit[], at: number): boolean {
  const unit = units[at]!;
  const next = units[at + 1]?.connector;
  return (
    (unit.connector === null || unit.connector === ";" || unit.connector === "\n") &&
    next !== "&" &&
    next !== "|" &&
    next !== "|&"
  );
}

/** How often the line spells the bare name; a read (`$name`, `${name}`), a step of a path (`a/name`) and an option (`-name`) set nothing. */
function bareMentions(source: string, name: string): number {
  const reads = new RegExp(`\\$${name}(?!\\w)|\\$\\{${name}\\}`, "g");
  return [...source.replace(reads, " ").matchAll(new RegExp(`(?<![\\w/-])${name}(?![\\w/])`, "g"))]
    .length;
}

/** `printf -vname` sets a name without spelling it as a word of its own. */
function setsThroughOption({ words }: ShellUnit): boolean {
  if (!words.some((word) => word.role === "name" && word.text === "printf")) return false;
  const first = words.find((word) => word.role === "arg");
  return first !== undefined && (first.expands || first.text.startsWith("-v"));
}

const endsProof = (word: ShellWord): boolean =>
  setsShellOwn(word) || (word.role === "name" && (word.expands || ENDS_PROOF.has(word.text)));

/** The names of the line whose value its text proves. */
export function namedValues(parse: ShellParse): ReadonlyMap<string, NamedValue> {
  const named = new Map<string, NamedValue>();
  const { source, units, words } = parse;
  const readable =
    parse.ok &&
    units.every((unit) => unit.kind !== "header" && !setsThroughOption(unit)) &&
    !words.some((word) => word.role === "operator" && word.text === "&") &&
    !units.some((unit) => !isStrictMode(unit) && unit.words.some(endsProof));
  if (!readable) return named;
  units.forEach((unit, at) => {
    if (!isPlainAssignment(unit) || !alwaysRunsHere(units, at)) return;
    for (const word of unit.words) {
      const [, name = "", text = ""] = ASSIGNMENT.exec(word.text) ?? [];
      if (!name || bareMentions(source, name) !== 1) continue;
      const spelled = source.slice(word.start + name.length + 1, word.end);
      if (FRESH_FOLDER.test(spelled)) named.set(name, { kind: "fresh-folder" });
      else if (!word.expands && text && !text.startsWith("-")) {
        named.set(name, { kind: "literal", text });
      }
    }
  });
  return named;
}

/** What the word stands for when it is one variable, alone or with the rest of a path behind it. */
export function valueOf(
  word: ShellWord,
  source: string,
  named: ReadonlyMap<string, NamedValue>
): NamedValue | undefined {
  const reference = REFERENCE.exec(source.slice(word.start, word.end));
  if (!reference) return undefined;
  const [, quote, bare, braced, outside, inside] = reference;
  const value = named.get(bare ?? braced ?? "");
  const rest = outside || inside || "";
  // A path into a `mktemp` folder starts at the disk's root where `mktemp` failed.
  if (value?.kind !== "literal") return quote && !rest ? value : undefined;
  if (!quote && !PLAIN_VALUE.test(value.text)) return undefined;
  return { kind: "literal", text: value.text + rest };
}
