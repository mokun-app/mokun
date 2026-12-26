/**
 * A provably read-only line that also names no place outside the given folders:
 * the proof behind asking nothing for it.
 */

import { realpathSync } from "node:fs";
import path from "node:path";

import { splitShellCommandSegments } from "../../sandbox/shell/shell-command-segments.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isProvablyReadOnlyShellCommand, parseShellInvocation } from "./shell-read-only.js";

/** Inspect-only tools that report the machine or other processes rather than files of the project. */
const HOST_STATE_READERS = new Set(["printenv", "ps", "lsof", "df", "du", "id", "whoami"]);
const REDIRECT_PREFIX_RE = /^\d*[<>]+&?/;

/** The place `candidate` really is: its nearest existing ancestor resolved through symlinks, the rest appended. */
function realPlaceOf(candidate: string): string {
  const tail: string[] = [];
  let current = candidate;
  for (;;) {
    try {
      return path.join(realpathSync.native(current), ...tail);
    } catch (error) {
      noteSuppressedError("shell-read-only-roots.realPlaceOf", error, "probe");
      const parent = path.dirname(current);
      if (parent === current) return candidate;
      tail.unshift(path.basename(current));
      current = parent;
    }
  }
}

function insideAnyRoot(place: string, roots: readonly string[]): boolean {
  return roots.some((root) => {
    const relative = path.relative(root, place);
    return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
  });
}

/**
 * True when the command is provably read-only AND every place it names stays
 * inside the given folders: the directory the line starts in, path operands,
 * `cd` targets (the folder later operands are read from, so each is checked
 * against every folder the line can be in) and symlinks. Host-state readers,
 * expansions and a bare `cd` do not qualify — the line then asks as before.
 */
export function isReadOnlyWithinRoots(
  command: string,
  roots: readonly string[],
  startDirectory: string | undefined = roots[0]
): boolean {
  if (roots.length === 0 || !startDirectory || !isProvablyReadOnlyShellCommand(command)) {
    return false;
  }
  const realRoots = roots.map((root) => realPlaceOf(path.resolve(root)));
  const start = realPlaceOf(path.resolve(realRoots[0]!, startDirectory));
  if (!insideAnyRoot(start, realRoots)) return false;
  const calls = splitShellCommandSegments(command.trim()).map(parseShellInvocation);
  const dirs = [start];
  for (const call of calls) {
    if (!call || call.argsExpand || HOST_STATE_READERS.has(call.name)) return false;
    if (call.name !== "cd") continue;
    const target = call.args.find((arg) => !arg.startsWith("-"));
    if (call.args.length !== 1 || target === undefined || target.startsWith("~")) return false;
    if (GLOB_RE.test(target)) return false;
    const place = realPlaceOf(path.resolve(dirs[dirs.length - 1]!, target));
    if (!insideAnyRoot(place, realRoots)) return false;
    dirs.push(place);
  }
  return calls.every((call) =>
    call!.args.every((arg) => {
      if (followsLinks(call!.name, arg)) return false;
      const value = operandPath(arg);
      if (value === undefined || value === "" || value === "/dev/null") return true;
      // A glob expands only in the shell, so its matches (and a symlink among
      // them) are never seen here.
      if (value.startsWith("~") || GLOB_RE.test(value)) return false;
      return dirs.every((dir) => insideAnyRoot(realPlaceOf(path.resolve(dir, value)), realRoots));
    })
  );
}

const GLOB_RE = /[*?[]/;

/**
 * Flags that make a reader follow symlinks or walk into them: grep `-R`,
 * `-L`/`-H` of ls / find / rg, tree `-l`, the long `--dereference` / `--follow`.
 * A link inside the folder may point anywhere, so such a line is not proven.
 */
function followsLinks(command: string, arg: string): boolean {
  if (/^--(?:dereference|follow)/.test(arg)) return true;
  if (!/^-[A-Za-z]/.test(arg) || arg.startsWith("--")) return false;
  const letters = arg.slice(1).split("=")[0]!;
  return /[RLH]/.test(letters) || (command === "tree" && letters.includes("l"));
}

/**
 * The path an argument may name: an operand, the value of `--opt=value`, a
 * redirect target, or a short option's attached value (`-f/etc/hosts`); a bare
 * flag names none.
 */
function operandPath(arg: string): string | undefined {
  if (!arg.startsWith("-")) return arg.replace(REDIRECT_PREFIX_RE, "");
  if (arg.includes("=")) return arg.slice(arg.indexOf("=") + 1);
  if (!arg.startsWith("--") && arg.length > 2 && /[/~.]/.test(arg.slice(2))) return arg.slice(2);
  return undefined;
}
