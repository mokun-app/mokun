/**
 * Removals that stay in the workspace: which `rm` commands of a command line
 * provably delete only entries below the workspace root.
 *
 * The shell safety plane asks for a recursive or forced delete because the text
 * alone cannot say what it reaches. Under the OS sandbox the reach ends at the
 * writable roots, and of those only the workspace holds the user's work. A
 * delete that names entries below its root (`rm -rf dist`, `rm -f
 * package-lock.json`) is then ordinary project work: what git tracks or would
 * track comes back through the shell snapshot, an ignored file does not.
 *
 * The proof reads structure and fails closed:
 *  - the line is flat: plain commands only, so every command the shell runs is
 *    one the parser listed (no substitution, subshell, loop, here-document, and
 *    no text another program runs);
 *  - the program is `rm` itself and every argument is a literal word;
 *  - the directory is followed through literal `cd`s. A `cd` may not have run
 *    (`||`, a missing folder), so an operand must land below the root from every
 *    directory the line could be in;
 *  - nothing before the `rm` can change what a path names: only `cd`, another
 *    `rm` and inspect-only commands may precede it (a `ln -s .. up` or `mv .git
 *    keep` earlier on the line would make a harmless spelling reach elsewhere),
 *    and nothing on the line runs in the background beside it;
 *  - a repository's own folder (`.git`, a folder holding one) is never covered:
 *    no snapshot brings its history back.
 * Anything that moves the shell another way or evaluates text ends the proof.
 */

import { existsSync } from "node:fs";
import path from "node:path";

import { expandShellCommandSegments } from "../../sandbox/shell/shell-command-segments.js";
import { parseShell, type ShellUnit, type ShellWord } from "../../sandbox/shell/shell-parse.js";
import { isProvablyReadOnlyShellCommand } from "./shell-read-only.js";
import { canonicalizeSandboxPath } from "../../sandbox/cache-paths.js";

/** Builtins that move the shell without a `cd`, change how `cd` reads its operand, or run text the parser did not list. */
const ENDS_PROOF = new Set(
  "pushd popd chdir source . eval exec builtin command setopt unsetopt set emulate alias autoload trap".split(
    " "
  )
);

/**
 * Directories one line is followed through; a line with more `cd`s is not proven.
 * @provenance cap
 */
const MAX_DIRECTORIES = 8;

interface PlainCommand {
  name: ShellWord;
  args: ShellWord[];
  /** A `NAME=value` stands in front: it may change which program the name runs or where `~` points. */
  assigned: boolean;
}

/** The program and arguments of a unit that is one plain command; a redirect may only discard output. */
function plainCommand(unit: ShellUnit): PlainCommand | null {
  let name: ShellWord | undefined;
  let assigned = false;
  const args: ShellWord[] = [];
  for (const word of unit.words) {
    if (word.role === "assign") assigned = true;
    if (word.role === "assign" || word.role === "redirect") continue;
    if (word.role === "name" && !name) name = word;
    else if (word.role === "arg" && name) args.push(word);
    else if (word.role !== "target" || word.expands || word.text !== "/dev/null") return null;
  }
  return name ? { name, args, assigned } : null;
}

/**
 * `operand` read from `base` the way the kernel walks it: a symlink is followed
 * before a later `..` steps up, so `link/../x` is beside the link's target.
 */
export function physicalPath(base: string, operand: string): string {
  let at = path.isAbsolute(operand) ? path.parse(operand).root : base;
  for (const part of operand.split(/[\\/]/)) {
    if (part === "" || part === ".") continue;
    at = part === ".." ? path.dirname(at) : canonicalizeSandboxPath(path.join(at, part));
  }
  return at;
}

function isStrictlyBelow(root: string, target: string): boolean {
  return target.startsWith(root.endsWith(path.sep) ? root : `${root}${path.sep}`);
}

/** A repository's metadata folder, or a folder that is a repository's top level. */
function reachesRepository(root: string, target: string): boolean {
  const inside = path.relative(root, target).split(path.sep);
  return (
    inside.some((part) => part.toLowerCase() === ".git") || existsSync(path.join(target, ".git"))
  );
}

/** The operand, read from `base`, is an entry below `root` once its symlinks are followed. */
function landsBelowRoot(operand: string, base: string, root: string): boolean {
  // `~`, `=`, `^` and `#` are zsh expansion or pattern characters the parser reads as text.
  if (operand === "" || /^=|[~^#]/.test(operand)) return false;
  const spelled = path.resolve(base, operand);
  const real = physicalPath(base, operand);
  return (
    isStrictlyBelow(root, real) &&
    !reachesRepository(root, real) &&
    !reachesRepository(root, spelled)
  );
}

/** Operands of `rm`: the words that are not options, and every word after `--`. */
function removalOperands(args: readonly ShellWord[]): string[] {
  const end = args.findIndex((arg) => arg.text === "--");
  const options = end === -1 ? args : args.slice(0, end);
  const rest = end === -1 ? [] : args.slice(end + 1);
  return [...options.filter((arg) => !arg.text.startsWith("-")), ...rest].map((arg) => arg.text);
}

/** Every argument is a literal word and every operand lands below the root from each directory. */
function removesBelowRoot(
  args: readonly ShellWord[],
  bases: readonly string[],
  root: string
): boolean {
  const operands = removalOperands(args);
  return (
    operands.length > 0 &&
    args.every((arg) => !arg.expands) &&
    operands.every((operand) => bases.every((base) => landsBelowRoot(operand, base, root)))
  );
}

/** Where a literal `cd` may leave the shell, or null when its target cannot be read from the text. */
function directoriesAfterCd(args: readonly ShellWord[], bases: readonly string[]): string[] | null {
  const [target, ...more] = args.filter((arg) => arg.text !== "--");
  // `-`, `+1` and `~` name a directory the line does not spell.
  if (!target || more.length > 0 || target.expands || /^[-+~]/.test(target.text)) return null;
  // zsh folds `..` in the text unless an option makes it walk the links: both are followed.
  const next = new Set(bases);
  for (const base of bases) {
    next.add(canonicalizeSandboxPath(path.resolve(base, target.text)));
    next.add(physicalPath(base, target.text));
  }
  return next.size > MAX_DIRECTORIES ? null : [...next];
}

/**
 * The texts of the line's `rm` commands that delete only entries below the
 * workspace root, whatever directory the line is in by then. Empty when the
 * line is not flat or nothing is proven; a text is listed only when every `rm`
 * spelled that way is proven. `cwd` is the directory the line starts in.
 */
export function workspaceEntryRemovals(
  command: string,
  workspaceRoot: string,
  cwd?: string
): ReadonlySet<string> {
  const proven = new Map<string, boolean>();
  const parse = parseShell(command);
  const flat =
    parse.ok &&
    parse.nests.length === 0 &&
    parse.units.every((unit) => unit.kind === "command" && unit.connector !== "&") &&
    expandShellCommandSegments(command).length === parse.units.length;
  // A search path for `cd` sends a relative target somewhere the text does not name.
  if (!flat || /cdpath/i.test(command) || process.env.CDPATH) return new Set();
  const root = canonicalizeSandboxPath(path.resolve(workspaceRoot));
  let bases: string[] | null = [canonicalizeSandboxPath(path.resolve(root, cwd ?? "."))];
  for (const unit of parse.units) {
    const line = plainCommand(unit);
    const name = line && !line.name.expands ? line.name.text : "";
    const isRemoval = name === "rm" || name === "/bin/rm";
    if (!line || name === "" || ENDS_PROOF.has(name) || (line.assigned && name === "cd")) {
      bases = null;
      continue;
    }
    if (name === "cd") {
      bases = bases && directoriesAfterCd(line.args, bases);
      continue;
    }
    if (!isRemoval) {
      // A command that may write can make a later path name something else.
      if (!isProvablyReadOnlyShellCommand(unit.text)) bases = null;
      continue;
    }
    const held = bases !== null && !line.assigned && removesBelowRoot(line.args, bases, root);
    proven.set(unit.text, held && proven.get(unit.text) !== false);
  }
  return new Set([...proven].filter(([, held]) => held).map(([text]) => text));
}
