/**
 * Disk locations a tool call filled with someone else's files: a cloned
 * repository and whatever a download wrote, from any domain. Reading them
 * later re-enters as untrusted text (the ledger's foreign roots). This is a
 * different question from `shell-retrieval`'s tainted set, which also gates
 * RUNNING a file and so follows only URLs found in untrusted content — a URL
 * the user typed stays runnable.
 */

import path from "node:path";

import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { gitSegment } from "../../sandbox/shell/git-segment.js";
import { shellCommandOfCall } from "./result-origin.js";
import {
  expandShellCommandSegments,
  segmentCommandWord,
  stripLeadingEnvAssignments,
  tokenizeSegment
} from "../../sandbox/shell/shell-command-segments.js";
import { downloadedPathsFromToolResult } from "./shell-retrieval.js";
import { trimTrailing } from "../../utils/char-trim.js";

/** `git clone` options that take the next token as their value. */
const CLONE_VALUE_FLAGS = new Set([
  "-b",
  "--branch",
  "--depth",
  "-o",
  "--origin",
  "--reference",
  "--reference-if-able",
  "-c",
  "--config",
  "--template",
  "-j",
  "--jobs",
  "--filter",
  "--separate-git-dir",
  "-u",
  "--upload-pack",
  "--shallow-since",
  "--shallow-exclude"
]);

/** The directory a clone creates when none is named: the last path part of the repository, minus `.git`. */
function defaultCloneDirectory(repository: string): string {
  const tail = trimTrailing(repository, "/").split(/[/:]/).pop() ?? "";
  return tail.replace(/\.git$/, "");
}

/** Operands (non-flag tokens) of a clone line, flag values skipped. */
function cloneOperands(args: readonly string[]): string[] {
  const operands: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (arg === "--") break;
    if (CLONE_VALUE_FLAGS.has(arg)) i += 1;
    else if (!arg.startsWith("-")) operands.push(arg);
  }
  return operands;
}

/** `gh repo clone <repository> [directory] [-- <git flags>]`. */
function ghCloneArguments(segment: string): string[] | undefined {
  if (segmentCommandWord(segment) !== "gh") return undefined;
  const tokens = tokenizeSegment(stripLeadingEnvAssignments(segment));
  const at = tokens.findIndex((token) => path.basename(token) === "gh");
  return tokens[at + 1] === "repo" && tokens[at + 2] === "clone" ? tokens.slice(at + 3) : undefined;
}

/** Where the named (or default) clone destination lands, `-C` directories applied. */
function cloneTarget(
  repository: string | undefined,
  directory: string | undefined,
  base: readonly string[]
): string | undefined {
  const destination = directory ?? (repository ? defaultCloneDirectory(repository) : "");
  if (!destination || destination === "." || destination === "..") return undefined;
  return path.posix.isAbsolute(destination) ? destination : path.posix.join(...base, destination);
}

/** The folder a `cd` segment moves to; undefined for any other segment. */
function changedDirectory(segment: string): string | undefined {
  if (segmentCommandWord(segment) !== "cd") return undefined;
  return tokenizeSegment(segment).find((token, index) => index > 0 && !token.startsWith("-"));
}

/** Directories `git clone` / `gh repo clone` create in a command line (the workspace itself, `.`, is never a root). */
export function cloneDestinations(command: string): string[] {
  const destinations: string[] = [];
  // Where the line stands by the time a segment runs: a clone after `cd vendor` lands under `vendor`.
  const moved: string[] = [];
  for (const segment of expandShellCommandSegments(command)) {
    const into = changedDirectory(segment);
    if (into !== undefined) {
      if (path.posix.isAbsolute(into)) moved.length = 0;
      moved.push(into);
      continue;
    }
    const git = gitSegment(segment);
    const ghArgs = git ? undefined : ghCloneArguments(segment);
    if (git?.subcommand !== "clone" && !ghArgs) continue;
    const [repository, directory] = cloneOperands(git ? git.args : (ghArgs ?? []));
    const target = cloneTarget(repository, directory, [...moved, ...(git?.directories ?? [])]);
    if (target) destinations.push(target);
  }
  return destinations;
}

/** `fromOwnServer`: the line asked nothing but the project's own server, so what it saved is the project's. */
export function foreignSourcePathsFromCall(
  toolName: string,
  argumentsJson: string,
  content: string,
  fromOwnServer = false
): string[] {
  const command = shellCommandOfCall(
    toolName,
    parseNormalizedToolArguments(argumentsJson || "{}"),
    content
  );
  return [
    ...new Set([
      ...(fromOwnServer
        ? []
        : downloadedPathsFromToolResult(toolName, argumentsJson, content, () => true)),
      ...(command === undefined ? [] : cloneDestinations(command))
    ])
  ];
}
