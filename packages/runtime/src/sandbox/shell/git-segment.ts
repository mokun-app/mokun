/** The git call a shell segment makes, and whether a segment asks a remote with the user's sign-in. */

import path from "node:path";

import {
  segmentCommandWord,
  stripLeadingEnvAssignments,
  tokenizeSegment
} from "./shell-command-segments.js";

/** Global options that take the next token as their value. */
const GIT_GLOBAL_VALUE_FLAGS = new Set([
  "-C",
  "-c",
  "--git-dir",
  "--work-tree",
  "--namespace",
  "--exec-path"
]);

export interface GitSegment {
  subcommand: string;
  args: string[];
  /** The `-C <dir>` options in order: the folder the subcommand runs in, relative to the shell's. */
  directories: string[];
}

/** `git [global options] <subcommand> …` — undefined when the segment is not a git call. */
export function gitSegment(segment: string): GitSegment | undefined {
  if (segmentCommandWord(segment) !== "git") return undefined;
  const tokens = tokenizeSegment(stripLeadingEnvAssignments(segment));
  let i = tokens.findIndex((token) => path.basename(token) === "git") + 1;
  const directories: string[] = [];
  for (; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    if (GIT_GLOBAL_VALUE_FLAGS.has(token)) {
      if (token === "-C" && tokens[i + 1] !== undefined) directories.push(tokens[i + 1]!);
      i += 1;
    } else if (!token.startsWith("-")) {
      return { subcommand: token, args: tokens.slice(i + 1), directories };
    }
  }
  return undefined;
}

/** git subcommands that talk to a remote. */
const GIT_REMOTE_SUBCOMMANDS = new Set([
  "clone",
  "fetch",
  "ls-remote",
  "pull",
  "push",
  "remote",
  "submodule"
]);
/** Programs that sign in with what the user stored outside the project. */
const SIGNED_IN_CLIENTS = new Set(["gh", "glab", "scp", "sftp", "ssh"]);

/** Whether the segment asks a remote that may want the user's sign-in. */
export function asksRemoteSignedIn(segment: string): boolean {
  const git = gitSegment(segment);
  return git
    ? GIT_REMOTE_SUBCOMMANDS.has(git.subcommand)
    : SIGNED_IN_CLIENTS.has(segmentCommandWord(segment));
}

/**
 * What a segment does, as coarse as a closed sandbox tells apart: its program,
 * for git also the subcommand, with all that talk to a remote as one. What
 * stopped `git ls-remote` stops `git fetch` too, and says nothing of `git branch`.
 */
export function segmentOperation(segment: string): string {
  const git = gitSegment(segment);
  if (!git) return segmentCommandWord(segment);
  return GIT_REMOTE_SUBCOMMANDS.has(git.subcommand) ? "git remote" : `git ${git.subcommand}`;
}
