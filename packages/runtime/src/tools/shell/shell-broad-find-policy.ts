/**
 * `find` that starts outside the chat workspace.
 *
 * An APPROVAL trigger: the command never auto-runs off the allowlist, so it
 * reaches the permission dialog and the user decides. A refusal would be a
 * dead end — it would point at `workspace_ls` / `workspace_glob` /
 * `workspace_search`, none of which can see outside the sandbox, so a bounded
 * lookup like `find <dir> -maxdepth 1` would have no working route at all.
 *
 * What matters is a $HOME-wide sweep: it is visible in a dialog instead of
 * impossible. Nothing here auto-approves, so the fiftieth click is still a click.
 */

import {
  expandShellCommandSegments,
  resolvesInsideWorkspace,
  tokenizeSegment
} from "../../sandbox/shell/shell-command-segments.js";

/** `find` options that precede the start paths; `-D` and `-O` (when detached) take a value. */
const FIND_LEADING_FLAGS = new Set(["-H", "-L", "-P", "-E", "-X", "-d", "-s", "-x"]);
const FIND_LEADING_FLAGS_WITH_VALUE = new Set(["-D", "-f"]);

/**
 * Start paths of the `find` in a segment: the words between its leading
 * options and the first expression word. `null` when the segment runs no `find`.
 */
function findStartPaths(segment: string): string[] | null {
  const words = tokenizeSegment(segment);
  const at = words.findIndex((word) => word === "find" || word.endsWith("/find"));
  if (at < 0) return null;
  const starts: string[] = [];
  let index = at + 1;
  while (index < words.length) {
    const word = words[index] ?? "";
    if (FIND_LEADING_FLAGS_WITH_VALUE.has(word)) {
      if (word === "-f" && words[index + 1]) starts.push(words[index + 1] ?? "");
      index += 2;
      continue;
    }
    if (FIND_LEADING_FLAGS.has(word) || /^-O\d*$/.test(word)) {
      index += 1;
      continue;
    }
    break;
  }
  for (; index < words.length; index += 1) {
    const word = words[index] ?? "";
    if (word.startsWith("-") || word === "(" || word === "!" || word === ")") break;
    if (/^[|;&<>]/.test(word)) break;
    starts.push(word);
  }
  return starts;
}

/** A start path whose location the harness can prove: no unexpanded variable, glob or substitution. */
function startStaysInside(start: string, workspaceRoot: string): boolean {
  const withoutHome = start.replace(/^\$HOME(?=\/|$)/, "~");
  if (/[$`*?[{]/.test(withoutHome)) return false;
  return resolvesInsideWorkspace(start, workspaceRoot);
}

/**
 * True when any `find` in the command starts outside the workspace.
 * Read by the allowlist gate to force an explicit approval.
 */
export function commandFindsOutsideWorkspace(command: string, workspaceRoot: string): boolean {
  const trimmed = command.trim();
  if (!trimmed || !/\bfind\b/.test(trimmed)) return false;

  for (const segment of expandShellCommandSegments(trimmed)) {
    const starts = findStartPaths(segment);
    if (!starts) continue;
    if (starts.some((start) => !startStaysInside(start, workspaceRoot))) return true;
  }
  return false;
}
