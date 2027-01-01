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
 *  - the program is `rm` itself and every argument is a literal word, or one
 *    variable the line gave a literal value (`shell-removal-variables.ts`);
 *  - the directory is followed through literal `cd`s. A `cd` may not have run
 *    (`||`, a missing folder), so an operand must land below the root from every
 *    directory the line could be in;
 *  - nothing before the `rm` can change what a path names: after a `ln -s .. up` or
 *    `mv .git keep` a harmless spelling would reach elsewhere. Only `cd`, `mkdir` (a new
 *    folder redirects nothing), another `rm` and inspect-only commands may precede a path; a plain name in the line's
 *    directory has no parent to redirect, so there a build step may too
 *    (`make clean; rm -f tool`), while a command that moves or links entries may
 *    not. The chat's own scratch folder holds only what its agent put there, so a path
 *    into it may follow a build step too. Nothing on the line runs in the background
 *    beside it;
 *  - a repository's own folder (`.git`, a folder holding one) is never covered:
 *    no snapshot brings its history back.
 * Anything that moves the shell another way or evaluates text ends the proof.
 *
 * `DROP TABLE` in a database file of that folder is read the same way: the
 * line could delete the whole file. A database elsewhere in the project is not.
 *
 * What runs after the last removal cannot change what it deleted, so the line is read
 * up to there. A folder `mktemp -d` made on the same line is the line's own, whatever
 * ran in between: an `rm` of nothing but such folders is covered on any line.
 */

import { existsSync } from "node:fs";
import path from "node:path";

import { expandShellCommandSegments } from "../../sandbox/shell/shell-command-segments.js";
import {
  parseShell,
  type ShellParse,
  type ShellUnit,
  type ShellWord
} from "../../sandbox/shell/shell-parse.js";
import { argvDestructiveReason } from "../../sandbox/shell/shell-safety-commands.js";
import {
  fileDatabaseOperand,
  isFileDatabase
} from "../../sandbox/shell/shell-safety-statements.js";
import { isProvablyReadOnlyShellCommand } from "./shell-read-only.js";
import { canonicalizeSandboxPath } from "../../sandbox/cache-paths.js";
import {
  alwaysRunsHere,
  ENDS_PROOF,
  isPlainAssignment,
  isStrictMode,
  namedValues,
  valueOf,
  type NamedValue
} from "./shell-removal-variables.js";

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
  /** A redirect names a file, which the command reads or writes. */
  redirected: boolean;
}

/** The program and arguments of a unit that is one plain command. */
function plainCommand(unit: ShellUnit): PlainCommand | null {
  let name: ShellWord | undefined;
  let assigned = false;
  let redirected = false;
  const args: ShellWord[] = [];
  for (const word of unit.words) {
    if (word.role === "assign") assigned = true;
    if (word.role === "assign" || word.role === "redirect") continue;
    if (word.role === "name" && !name) name = word;
    else if (word.role === "arg" && name) args.push(word);
    else if (word.role !== "target" || word.expands) return null;
    else if (word.text !== "/dev/null") redirected = true;
  }
  return name ? { name, args, assigned, redirected } : null;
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

/** Gives an entry another name, or names a repository's own folder. */
function movesEntries(unit: ShellUnit): boolean {
  return unit.words.some((word) =>
    /^(?:mv|ln|link|rename|install)$|^\.git$/i.test(path.basename(word.text.replace(/["'\\]/g, "")))
  );
}

export interface RemovalSetting {
  /** The directory the line starts in; the workspace root when absent. */
  cwd?: string | undefined;
  /** The chat's own scratch folder, from the workspace root. */
  scratchFolder?: string | undefined;
}

/** Real paths a removal may stay below. */
interface Ground {
  root: string;
  /** The chat's own scratch folder; null where the caller names none. */
  scratch: string | null;
}

const PLAIN_NAME = /^(?:\.\/)?[^/\\]+\/?$/;

/** Every argument is a literal word and every operand lands below the root from each directory. */
function removesBelowRoot(
  args: readonly ShellWord[],
  bases: readonly string[],
  { root, scratch }: Ground,
  written: boolean
): boolean {
  const operands = removalOperands(args);
  const landsBelow = (operand: string, folder: string) =>
    bases.every((base) => landsBelowRoot(operand, base, folder));
  return (
    operands.length > 0 &&
    args.every((arg) => !arg.expands) &&
    operands.every(
      (operand) =>
        (scratch !== null && landsBelow(operand, scratch)) ||
        ((!written || PLAIN_NAME.test(operand)) && landsBelow(operand, root))
    )
  );
}

/** The client's statements reach nothing but a database file of the scratch folder. */
function changesScratchDatabase(
  line: PlainCommand,
  args: readonly ShellWord[],
  bases: readonly string[],
  { scratch }: Ground
): boolean {
  if (scratch === null) return false;
  const literal = args.every((arg) => !arg.expands);
  const file =
    literal &&
    fileDatabaseOperand(
      line.name.text,
      args.map((arg) => arg.text)
    );
  return !!file && bases.every((base) => landsBelowRoot(file, base, scratch));
}

/** Where a literal `cd` may leave the shell, or null when its target cannot be read from the text. */
function directoriesAfterCd(
  args: readonly ShellWord[],
  bases: readonly string[],
  runs: boolean
): string[] | null {
  const [target, ...more] = args.filter((arg) => arg.text !== "--");
  // `-`, `+1` and `~` name a directory the line does not spell.
  if (!target || more.length > 0 || target.expands || /^[-+~]/.test(target.text)) return null;
  // zsh folds `..` in the text unless an option makes it walk the links: both are followed.
  const reached = (base: string) => existsSync(path.resolve(base, target.text));
  // A `cd` that runs, into a folder that is there, does not leave the line where it was.
  const next = new Set(runs && bases.every(reached) ? [] : bases);
  for (const base of bases) {
    next.add(canonicalizeSandboxPath(path.resolve(base, target.text)));
    next.add(physicalPath(base, target.text));
  }
  return next.size > MAX_DIRECTORIES ? null : [...next];
}

const MAKES_FOLDERS: ReadonlySet<string> = new Set(["mkdir", "/bin/mkdir"]);

const isRemoval = ({ name }: PlainCommand): boolean =>
  !name.expands && (name.text === "rm" || name.text === "/bin/rm");

/** A command the safety plane would ask about and this proof can answer. */
const needsProof = (unit: ShellUnit): boolean => {
  const line = plainCommand(unit);
  if (!line || line.name.expands) return false;
  const answers = isRemoval(line) || isFileDatabase(line.name.text);
  return answers && argvDestructiveReason(unit.text) !== null;
};

/** The line up to its last removal, unless a pipe or the background lets what follows run beside it. */
function upToLastRemoval(parse: ShellParse): ShellParse {
  const last = parse.units.findLastIndex(needsProof);
  const after = parse.units[last + 1]?.connector;
  if (last < 0 || after === "&" || after === "|" || after === "|&") return parse;
  return parseShell(parse.source.slice(0, parse.units[last]!.end));
}

/** The arguments with each variable the line gave a literal value read as that value. */
function readArguments(
  line: PlainCommand,
  source: string,
  named: ReadonlyMap<string, NamedValue>
): ShellWord[] {
  return line.args.map((arg) => {
    const value = valueOf(arg, source, named);
    return value?.kind === "literal" ? { ...arg, text: value.text, expands: false } : arg;
  });
}

/** `rc=$?`: keeps an exit code. */
const keepsExitCode = (unit: ShellUnit): boolean => /^\w+=\$\?$/.test(unit.text.trim());

/** The removals that stay below the root on a flat line, by text; false where one does not. */
function removalsBelowRoot(
  parse: ShellParse,
  workspaceRoot: string,
  { cwd, scratchFolder }: RemovalSetting
): Map<string, boolean> {
  const proven = new Map<string, boolean>();
  const flat =
    parse.ok &&
    parse.nests.length === 0 &&
    parse.units.every((unit) => unit.kind === "command" && unit.connector !== "&") &&
    expandShellCommandSegments(parse.source).length === parse.units.length;
  // A search path for `cd` sends a relative target somewhere the text does not name.
  if (!flat || /cdpath/i.test(parse.source) || process.env.CDPATH) return proven;
  const named = namedValues(parse);
  const root = canonicalizeSandboxPath(path.resolve(workspaceRoot));
  const scratch = scratchFolder ? canonicalizeSandboxPath(path.resolve(root, scratchFolder)) : null;
  const ground = { root, scratch };
  let bases: string[] | null = [canonicalizeSandboxPath(path.resolve(root, cwd ?? "."))];
  let written = false;
  for (const [at, unit] of parse.units.entries()) {
    if (isStrictMode(unit)) continue;
    const literal = unit.words.every((word) => !word.expands);
    if (isPlainAssignment(unit) && (literal || keepsExitCode(unit))) continue;
    const line = plainCommand(unit);
    const name = line && !line.name.expands ? line.name.text : "";
    if (!line || name === "" || ENDS_PROOF.has(name) || (line.assigned && name === "cd")) {
      bases = null;
      continue;
    }
    const { assigned } = line;
    if (line.redirected) written = true;
    if (name === "cd") {
      const runs = proven.size === 0 && alwaysRunsHere(parse.units, at);
      bases = bases && !written ? directoriesAfterCd(line.args, bases, runs) : null;
      continue;
    }
    const args = readArguments(line, parse.source, named);
    if (!isRemoval(line)) {
      if (needsProof(unit)) {
        const held =
          bases !== null && !assigned && changesScratchDatabase(line, args, bases, ground);
        proven.set(unit.text, held && proven.get(unit.text) !== false);
      }
      // A command that may write can make a later path name something else.
      if (!line.redirected && isProvablyReadOnlyShellCommand(unit.text)) continue;
      if (!assigned && MAKES_FOLDERS.has(name)) continue;
      if (assigned || movesEntries(unit)) bases = null;
      written = true;
      continue;
    }
    const held =
      bases !== null &&
      !assigned &&
      !line.redirected &&
      removesBelowRoot(args, bases, ground, written);
    proven.set(unit.text, held && proven.get(unit.text) !== false);
  }
  return proven;
}

/** An `rm` whose operands are all folders `mktemp -d` made on this line. */
function removesOwnFolders(
  unit: ShellUnit,
  source: string,
  named: ReadonlyMap<string, NamedValue>
): boolean {
  const line = plainCommand(unit);
  if (!line || !isRemoval(line) || line.assigned) return false;
  const operands = line.args.filter((arg) => arg.expands || !arg.text.startsWith("-"));
  return (
    operands.length > 0 &&
    operands.every((arg) => valueOf(arg, source, named)?.kind === "fresh-folder")
  );
}

/**
 * The texts of the line's removals that delete only entries below the workspace
 * root, whatever directory the line is in by then, tables of a scratch database, or
 * folders the line made for itself. Empty when nothing is proven; a text is listed only when every
 * command spelled that way is proven.
 */
export function workspaceEntryRemovals(
  command: string,
  workspaceRoot: string,
  setting: RemovalSetting = {}
): ReadonlySet<string> {
  const whole = parseShell(command);
  const parse = upToLastRemoval(whole);
  const proven = removalsBelowRoot(parse, workspaceRoot, setting);
  // The same text inside a later substitution or loop is not the one that was read.
  const spelled = expandShellCommandSegments(command);
  const read = expandShellCommandSegments(parse.source);
  const times = (texts: readonly string[], text: string) => texts.filter((t) => t === text).length;
  const held = [...proven]
    .filter(([text, below]) => below && times(spelled, text) === times(read, text))
    .map(([text]) => text);
  const named = namedValues(whole);
  const own = whole.units
    .filter((unit) => removesOwnFolders(unit, whole.source, named))
    .map((unit) => unit.text);
  return new Set([...held, ...own]);
}
