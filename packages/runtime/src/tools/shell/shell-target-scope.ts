/**
 * Where a segment's targets live, seen from the folders the shell may write.
 * `outside_workspace` is a proof, never a guess.
 */

import path from "node:path";

import { segmentCommandWord } from "../../sandbox/shell/shell-command-segments.js";
import { shellWords, type ShellWord } from "../../sandbox/shell/shell-words.js";
import { canonicalizeSandboxPath } from "../../sandbox/cache-paths.js";
import { expandHome } from "../../workspace/workspace-path-resolve.js";
import { physicalPath } from "./shell-workspace-removal.js";

/** Where the command's target lives, when a target can be identified at all. */
export type ShellSafetyScope = "inside_workspace" | "outside_workspace" | "unknown";

/** The segment as the shell reads it: `'rm' -rf`, `r\m` and `$'\x72m'` are all `rm`. */
export function dequotedSegment(segment: string): string {
  return shellWords(segment)
    .map((word) => word.text)
    .join(" ");
}

/** Words after the command word, flags dropped. */
function commandOperands(segment: string): ShellWord[] {
  const words = shellWords(segment);
  const command = segmentCommandWord(dequotedSegment(segment));
  const at = words.findIndex(
    (word) => (word.text.split("/").pop() ?? word.text).toLowerCase() === command
  );
  const operands: ShellWord[] = [];
  let flagsEnded = false;
  for (const word of words.slice(at + 1)) {
    if (!flagsEnded && word.text === "--") flagsEnded = true;
    else if (flagsEnded || !word.text.startsWith("-")) operands.push(word);
  }
  return operands;
}

/** `inner` is `outer` or lies below it. */
function holdsPath(outer: string, inner: string): boolean {
  return (
    inner === outer || inner.startsWith(outer.endsWith(path.sep) ? outer : `${outer}${path.sep}`)
  );
}

/**
 * A path as spelled and through its symlinks, in one letter case and one
 * Unicode form: `/tmp/x` and `/private/tmp/x`, `/Users` and `/USERS` name the
 * same folder on the file systems Mokun runs on. Folding may only add matches,
 * and a match here means "ask".
 */
function comparablePaths(absolute: string): string[] {
  return [absolute, canonicalizeSandboxPath(absolute)].map((entry) =>
    entry.normalize("NFC").toLowerCase()
  );
}

/**
 * The operand names a place apart from every folder the shell may write:
 * neither in one nor around one (`~`, `/`, a parent folder hold the workspace,
 * and deleting them deletes it). Only an absolute or home path proves that;
 * where a relative one points depends on the directory the command runs in.
 */
function operandIsOutside(operand: ShellWord, writable: readonly string[]): boolean {
  if (operand.expands) return false;
  const spelled = expandHome(operand.text);
  if (!path.isAbsolute(spelled)) return false;
  const targets = [path.resolve(spelled), physicalPath(path.sep, spelled)].flatMap(comparablePaths);
  return writable.every((root) =>
    comparablePaths(root).every((folder) =>
      targets.every((target) => !holdsPath(folder, target) && !holdsPath(target, folder))
    )
  );
}

/**
 * Where the segment's targets live. `outside_workspace` only when EVERY
 * operand is provably outside the workspace and the chat's other write roots:
 * one inside, relative or unresolvable operand (`rm -rf src /dev/null`) keeps
 * the segment as dangerous as its worst target.
 */
export function targetScope(segment: string, writable: readonly string[]): ShellSafetyScope {
  const tokens = segment.match(/(?:^|\s)(~?\/[^\s;|&]*|\.\.\/[^\s;|&]*)/g);
  if (!tokens || tokens.length === 0) return "unknown";
  const operands = commandOperands(segment);
  if (operands.length === 0) return "unknown";
  return operands.every((operand) => operandIsOutside(operand, writable))
    ? "outside_workspace"
    : "inside_workspace";
}
