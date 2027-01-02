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

/** What `gh` and `glab` do to a repository, by the verb after the noun (`pr comment`). */
const HOSTING_WRITES = new Set(
  (
    "approve archive cancel close comment create delete delete-asset develop disable edit enable " +
    "fork link lock merge note pin ready rebase rename reopen rerun retry review revert run set " +
    "sync transfer unarchive unlock unpin update update-branch upload"
  ).split(" ")
);
const API_FIELD = /^(?:-[fF]|--(?:raw-)?field|--form|--input)(?:=|$)/;

/** `gh api`: a method other than GET, or fields without a method, which make it a POST. */
function apiCallWrites(args: readonly string[]): boolean {
  const at = args.findIndex((arg) => /^(?:-X|--method)/.test(arg));
  const given = at === -1 ? undefined : args[at]!.replace(/^(?:-X|--method)=?/, "");
  const method = given === "" ? args[at + 1] : given;
  if (method !== undefined) return method.toUpperCase() !== "GET";
  // Every GraphQL call is a POST; only a mutation changes something.
  if (args.includes("graphql")) return args.some((arg) => /\bmutation\b/.test(arg));
  return args.some((arg) => API_FIELD.test(arg));
}

/** Whether the segment changes something at the hosting service under the user's name. */
export function publishesSignedIn(segment: string): boolean {
  const git = gitSegment(segment);
  if (git) return git.subcommand === "push";
  const program = segmentCommandWord(segment);
  if (program !== "gh" && program !== "glab") return false;
  const tokens = tokenizeSegment(stripLeadingEnvAssignments(segment));
  const args = tokens.slice(tokens.findIndex((token) => path.basename(token) === program) + 1);
  const [noun, verb] = args.filter((arg) => !arg.startsWith("-"));
  return noun === "api" ? apiCallWrites(args) : HOSTING_WRITES.has(verb ?? "");
}
