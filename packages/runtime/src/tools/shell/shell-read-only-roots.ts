/**
 * Which commands of a line name no place outside the given folders: the proof
 * behind asking nothing for a read-only line, and behind the shipped allow list.
 */

import { type Dirent, readdirSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

import { splitShellCommandSegments } from "../../sandbox/shell/shell-command-segments.js";
import { isCredentialFilePath } from "../../utils/redaction.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import {
  followsLinks,
  operandPath,
  placeWords,
  readsNoPlace,
  readsStdinWithoutOperand
} from "./shell-place-operands.js";
import {
  isProvablyReadOnlyShellCommand,
  parseShellInvocation,
  type ShellInvocation
} from "./shell-read-only.js";

/** Inspect-only tools that report the machine or other processes rather than files of the project. */
const HOST_STATE_READERS = new Set(["printenv", "ps", "lsof", "df", "du", "id", "whoami"]);
const GLOB_RE = /[*?[]/;
/** `$?`, `$*`: a parameter, not a glob. */
const SPECIAL_PARAMETER_RE = /\$[?*]/g;
/**
 * Folder entries a glob is followed through before its line counts as unproven.
 * @provenance cap
 */
const GLOB_MAX_PLACES = 2_000;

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

/** The entries of a folder, none for a file or a missing one; undefined where it cannot be read. */
function folderEntries(place: string): Dirent[] | undefined {
  try {
    if (!statSync(place, { throwIfNoEntry: false })?.isDirectory()) return [];
    return readdirSync(place, { withFileTypes: true });
  } catch (error) {
    noteSuppressedError("shell-read-only-roots.folderEntries", error, "probe");
    return undefined;
  }
}

/** What a glob component can stand for in one folder; undefined where an entry settles that nothing is proven. */
function globEntries(place: string, component: string, leading: boolean): string[] | undefined {
  const entries = folderEntries(place);
  if (!entries) return undefined;
  const places: string[] = [];
  for (const entry of entries) {
    // The shell hands a matching `-x` file over as an option.
    if (leading && entry.name.startsWith("-")) return undefined;
    const full = path.join(place, entry.name);
    if (isCredentialFilePath(entry.name) && path.matchesGlob(entry.name, component)) {
      return undefined;
    }
    places.push(entry.isSymbolicLink() ? realPlaceOf(full) : full);
  }
  return places;
}

/**
 * Whether everything a glob can stand for lies inside the folders. Every entry
 * of a folder the glob looks into counts, not only the matching ones: how the
 * shell matches is its own affair, and only a symlink leads outside. `**` is
 * not followed.
 */
function globStaysInside(dir: string, pattern: string, roots: readonly string[]): boolean {
  const components = pattern.split("/");
  const firstGlob = components.findIndex((component) => GLOB_RE.test(component));
  const literal = components.slice(0, firstGlob).join("/") || (firstGlob > 0 ? "/" : ".");
  let places = [realPlaceOf(path.resolve(dir, literal))];
  if (pattern.includes("**") || !insideAnyRoot(places[0]!, roots)) return false;
  for (const [index, component] of components.entries()) {
    if (index < firstGlob || component === "") continue;
    const next: string[] = [];
    for (const place of places) {
      const found = GLOB_RE.test(component)
        ? globEntries(place, component, index === 0)
        : [realPlaceOf(path.join(place, component))];
      if (!found || next.length + found.length > GLOB_MAX_PLACES) return false;
      next.push(...found);
    }
    if (!next.every((place) => insideAnyRoot(place, roots))) return false;
    places = next;
  }
  return true;
}

/** The folders a line can be in; `unknown` once a `cd` cannot be followed. */
interface LineFolders {
  dirs: string[];
  unknown: boolean;
}

/** The folder a literal `cd` leads to; undefined where only the shell knows. */
function cdTarget(call: ShellInvocation, from: string): string | undefined {
  const target = call.args.find((arg) => !arg.startsWith("-"));
  if (call.argsExpand || call.args.length !== 1 || target === undefined) return undefined;
  if (target.startsWith("~") || GLOB_RE.test(target)) return undefined;
  return realPlaceOf(path.resolve(from, target));
}

function lineFolders(calls: ReadonlyArray<ShellInvocation | null>, start: string): LineFolders {
  const dirs = [start];
  for (const call of calls) {
    if (call?.name !== "cd") continue;
    const place = cdTarget(call, dirs[dirs.length - 1]!);
    if (place === undefined) return { dirs, unknown: true };
    dirs.push(place);
  }
  return { dirs, unknown: false };
}

function callStaysInside(
  call: ShellInvocation,
  line: LineFolders,
  roots: readonly string[]
): boolean {
  if (readsNoPlace(call)) {
    return !call.argWords.some(
      ({ expands, text }) => expands && GLOB_RE.test(text.replace(SPECIAL_PARAMETER_RE, ""))
    );
  }
  if (call.argsExpand || call.args.some((arg) => followsLinks(call.name, arg))) return false;
  const named = placeWords(call).flatMap((word) => {
    const value = operandPath(word.text);
    return value === undefined || value === "" || value === "/dev/null"
      ? []
      : [{ value, glob: word.expands && GLOB_RE.test(value) }];
  });
  if (named.length === 0 && readsStdinWithoutOperand(call)) return true;
  if (line.unknown || !line.dirs.every((dir) => insideAnyRoot(dir, roots))) return false;
  return named.every(
    ({ value, glob }) =>
      !value.startsWith("~") &&
      line.dirs.every((dir) =>
        glob
          ? globStaysInside(dir, value, roots)
          : insideAnyRoot(realPlaceOf(path.resolve(dir, value)), roots)
      )
  );
}

/**
 * For each command of a line whether every place it reads provably lies inside
 * the given folders: the directory the line starts in, path operands, `cd`
 * targets (the folder later operands are read from, so each is checked against
 * every folder the line can be in), globs and symlinks. It says nothing about
 * what a command does; that is the caller's to know.
 */
export function segmentsWithinRoots(
  segments: readonly string[],
  roots: readonly string[],
  startDirectory: string | undefined = roots[0]
): boolean[] {
  if (roots.length === 0 || !startDirectory) return segments.map(() => false);
  const realRoots = roots.map((root) => realPlaceOf(path.resolve(root)));
  const start = realPlaceOf(path.resolve(realRoots[0]!, startDirectory));
  const calls = segments.map(parseShellInvocation);
  const line = lineFolders(calls, start);
  return calls.map((call) => call !== null && callStaysInside(call, line, realRoots));
}

/**
 * True when the command is provably read-only AND stays inside the given
 * folders. Host-state readers and expansions do not qualify — the line then
 * asks as before.
 */
export function isReadOnlyWithinRoots(
  command: string,
  roots: readonly string[],
  startDirectory: string | undefined = roots[0]
): boolean {
  if (!isProvablyReadOnlyShellCommand(command)) return false;
  const segments = splitShellCommandSegments(command.trim());
  const answerable = segments.every((segment) => {
    const call = parseShellInvocation(segment);
    return call !== null && !call.argsExpand && !HOST_STATE_READERS.has(call.name);
  });
  return answerable && segmentsWithinRoots(segments, roots, startDirectory).every(Boolean);
}
