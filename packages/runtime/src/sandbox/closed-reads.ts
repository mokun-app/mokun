/**
 * What a chat's refused reads (`permissions/refused-reads.ts`) mean for a
 * command. Two halves: the profile closes the paths below the process, whatever
 * the command text says, and a command that names one is refused before it runs,
 * which also holds for a run that leaves the sandbox or has none.
 */

import os from "node:os";
import path from "node:path";

import { isPathInsideRoot } from "../utils/path-inside-root.js";
import { canonicalizeSandboxPath } from "./cache-paths.js";
import { absoluteSegments, commandPaths, isInsideSegments } from "./command-path-segments.js";
import type { ClosedReads, ShellSandboxProfileInput } from "./types.js";

/** System state every program loads from; closing it would stop the shell itself. */
const SYSTEM_ROOTS = [
  "/bin",
  "/dev",
  "/etc",
  "/lib",
  "/lib64",
  "/nix",
  "/private/etc",
  "/proc",
  "/sbin",
  "/System",
  "/usr"
] as const;

/**
 * The paths a profile closes, and the roots inside them it opens again. A
 * refused folder that holds the home folder, a `PATH` directory or system state
 * cannot be closed without breaking every command; the text check alone holds it.
 */
export function closedReadRules(input: ShellSandboxProfileInput): {
  closed: string[];
  open: string[];
} {
  const { closedReads } = input;
  if (!closedReads || closedReads.closed.length === 0) return { closed: [], open: [] };
  const needed = [os.homedir(), ...(input.pathEnv ?? "").split(path.delimiter)]
    .filter((entry) => path.isAbsolute(entry))
    .map(canonicalizeSandboxPath);
  const closed = [...new Set(closedReads.closed.map(canonicalizeSandboxPath))].filter(
    (target) =>
      !needed.some((entry) => isPathInsideRoot(target, entry)) &&
      !SYSTEM_ROOTS.some((root) => isPathInsideRoot(target, root) || isPathInsideRoot(root, target))
  );
  const open = [
    input.workspaceRoot,
    ...closedReads.reopened,
    ...(input.extraWritablePaths ?? []),
    ...(input.readRoots ?? []),
    ...(input.extraReadOnlyPaths ?? [])
  ].map(canonicalizeSandboxPath);
  return {
    // A folder the user attached since answers for everything in it.
    closed: closed.filter((target) => !open.some((root) => isPathInsideRoot(root, target))),
    open: [...new Set(open)].filter((root) =>
      closed.some((target) => isPathInsideRoot(target, root))
    )
  };
}

/** The refused path a command line names, or undefined; `openRoots` are the project and what is attached to the chat. */
export function closedReadNamedBy(
  command: string,
  reads: ClosedReads,
  openRoots: readonly string[]
): string | undefined {
  if (reads.closed.length === 0) return undefined;
  const spellings = (target: string) =>
    [...new Set([target, canonicalizeSandboxPath(target)])].map(absoluteSegments);
  const open = [...openRoots, ...reads.reopened].flatMap(spellings);
  const named = commandPaths(command)
    .filter(
      ({ rooted, segments }) => rooted && !open.some((root) => isInsideSegments(segments, root))
    )
    .map(({ segments }) => segments);
  return reads.closed.find((target) =>
    spellings(target).some((root) => named.some((segments) => isInsideSegments(segments, root)))
  );
}
