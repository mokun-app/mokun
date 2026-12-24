/**
 * Path-boundary plane, roots half — a write root other than the workspace (a
 * chat working folder, a session write grant, a remembered folder) is a project
 * of its own: the same consent-bearing configs, git control files and
 * harness-owned directories guard it as they guard the workspace.
 */

import nodePath from "node:path";
import { phrase, renderBasePhrase } from "../presentation/display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import type { PolicyRefusal } from "../steering-render.js";
import { noApprovalClause } from "./path-boundary-read.js";
import { gitControlEntryOf } from "../../tools/shell-sandbox/git-protected-paths.js";
import { PROJECT_CONSENT_ENTRIES } from "../../tools/workspace-write/path-identity.js";
import { isCodeMockupSegments } from "../../design/code-mockups.js";

/** Directories Mokun owns inside a project; see `HARNESS_OWNED_DIRECTORIES` in the policy. */
export const HARNESS_OWNED_DIRECTORY_NAMES = [".codegraph", ".mokun"] as const;

const CLAUDE_SETTINGS_NAME_RE = /^settings[^/]*\.json$/;

function segmentsOf(path: string): string[] {
  return nodePath.posix
    .normalize(path.replace(/\\/g, "/"))
    .toLowerCase()
    .split("/")
    .filter((segment) => segment.length > 0 && segment !== ".");
}

function runAt(segments: readonly string[], start: number, entry: readonly string[]): boolean {
  return entry.every((part, offset) => segments[start + offset] === part);
}

/** `entry` named anywhere in `segments`, or the path is `entry` / one of its ancestors by tail. */
function matchesEntry(segments: readonly string[], entry: readonly string[]): boolean {
  for (let start = 0; start + entry.length <= segments.length; start += 1) {
    if (runAt(segments, start, entry)) return true;
  }
  for (let length = 1; length < entry.length; length += 1) {
    if (runAt(segments, segments.length - length, entry.slice(0, length))) return true;
  }
  return false;
}

/** The git control entry `path` is, holds or sits in; the names and git dirs are the shell sandbox's own. */
export function gitControlEntry(path: string): string | undefined {
  return gitControlEntryOf(segmentsOf(path));
}

/**
 * The consent-bearing project file `path` is, holds or sits in, wherever its project
 * root is: the consent table, Claude settings variants and git control files.
 * For paths under a folder the workspace policy cannot resolve a root for.
 */
export function projectControlEntry(path: string): string | undefined {
  const segments = segmentsOf(path);
  const listed = PROJECT_CONSENT_ENTRIES.filter((entry) => entry.toolWrite === "consent").map(
    (entry) => entry.segments.map((s) => s.toLowerCase())
  );
  const hit = listed.find((entry) => matchesEntry(segments, entry));
  if (hit) return hit.join("/");
  const git = gitControlEntryOf(segments);
  if (git) return git;
  const claude = segments.findIndex(
    (segment, index) =>
      segment === ".claude" && CLAUDE_SETTINGS_NAME_RE.test(segments[index + 1] ?? "")
  );
  return claude >= 0 ? `.claude/${segments[claude + 1]}` : undefined;
}

function commonPrefixLength(a: readonly string[], b: readonly string[]): number {
  let length = 0;
  while (length < a.length && length < b.length && a[length] === b[length]) length += 1;
  return length;
}

/**
 * The harness-owned directory an outside absolute path sits in, below the
 * folders already known (the workspace's own ancestors and every root that
 * contains it); `.mokun/tmp` scratch and `.mokun/mockups` are not harness-owned space.
 */
export function harnessOwnedBelowRoots(
  absolute: string,
  knownRoots: readonly string[]
): string | undefined {
  const segments = segmentsOf(absolute);
  const skip = Math.max(
    0,
    ...knownRoots.map((root) => commonPrefixLength(segments, segmentsOf(root)))
  );
  const below = segments.slice(skip);
  const index = below.findIndex((segment) =>
    (HARNESS_OWNED_DIRECTORY_NAMES as readonly string[]).includes(segment)
  );
  if (index < 0) return undefined;
  if (below[index] === ".mokun" && below[index + 1] === "tmp") return undefined;
  if (isCodeMockupSegments(below.slice(index))) return undefined;
  return below.slice(index).join("/");
}

export function outsideWorkspacePhrase(path: string, toolName: string): DisplayPhrase {
  return phrase("ask.permission.write_outside", { tool: toolName, path });
}

export function buildOutsideWorkspaceMessage(path: string, toolName: string): string {
  return renderBasePhrase(outsideWorkspacePhrase(path, toolName));
}

/**
 * The same verdict when there is nobody to ask — a refusal, and it has to read
 * like one.
 *
 * `buildOutsideWorkspaceMessage` is dialog prose, so a block that used it did
 * not read as a refusal on the tool card.
 */
export function buildOutsideWorkspaceRefusal(
  path: string,
  toolName: string,
  asked = false
): PolicyRefusal {
  return {
    code: "outside_workspace",
    body:
      `\`${toolName}\` may not write to \`${path}\`: it is outside ` +
      `the project folder and ${noApprovalClause(asked, "you for confirmation")}. ` +
      "Write inside the project instead."
  };
}
