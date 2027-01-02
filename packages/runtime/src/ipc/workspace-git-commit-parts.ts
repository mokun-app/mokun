/**
 * A commit of single hunks: what one changed file offers, which of its hunks are the asking chat's
 * alone, and the commit itself from an index of its own, so neither the working copy nor what the
 * user staged elsewhere moves.
 */

import { createHash, randomUUID } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

import type * as Diff from "diff";

import { gitDeadline } from "../platform/learned-exec.js";
import { commitIndex } from "../tools/git/git-commit.js";
import { gitErrorDetail, refTip } from "../tools/git/git-failure.js";
import { gitRead } from "../tools/git/git-read.js";
import type { CommitOutcome } from "../tools/git/git-commit-series.js";
import { mergeStateFor, unfinishedMergeError } from "../tools/git/git-unfinished-merge.js";
import { loadOnce } from "../utils/load-once.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { asRecordOrEmpty } from "../utils/unknown-record.js";
import { runHostProgram } from "../workspace/host-git.js";
import type { ChatFileHistory } from "./workspace-git-foreign-changes.js";
import { resolveContainedWorkspacePath } from "./workspace-contained-path.js";
import { applyPatch } from "./workspace-git-inspector.js";
import { parsePatch, type WorkspaceDiffHunk } from "./workspace-git-patch.js";

const requireOwn = createRequire(import.meta.url);
const diffLibrary = loadOnce(() => requireOwn("diff") as typeof Diff);

export interface GitCommitHunk {
  /** Names the changed text, not its place: it holds while lines move elsewhere in the file. */
  id: string;
  /** The hunk as git prints it, header line first. */
  text: string;
  /** It holds changes that are not the asking chat's. */
  otherChanges?: true;
}

export type GitCommitHunks =
  { success: true; hunks: GitCommitHunk[] } | { success: false; error: string };

/** Of a file named here only these hunks go into the commit; a file not named goes whole. */
export interface GitCommitPart {
  path: string;
  hunks: string[];
}

const CHANGED_MEANWHILE = "changed meanwhile. Nothing was committed; choose its changes again.";

export function commitPartsOf(params: unknown): GitCommitPart[] {
  const { parts } = asRecordOrEmpty(params);
  return (Array.isArray(parts) ? parts : []).flatMap((entry): GitCommitPart[] => {
    const { path: file, hunks } = asRecordOrEmpty(entry);
    const ids = Array.isArray(hunks)
      ? hunks.filter((id): id is string => typeof id === "string")
      : [];
    return typeof file === "string" && file !== "" ? [{ path: file, hunks: ids }] : [];
  });
}

async function git(workspaceRoot: string, args: string[]): Promise<string> {
  const { stdout } = await gitRead(args, {
    cwd: workspaceRoot,
    maxBuffer: 4 * 1024 * 1024,
    learn: gitDeadline(args[0] ?? "git", 30_000)
  });
  return stdout;
}

function textOf(hunk: WorkspaceDiffHunk): string {
  return [hunk.header, ...hunk.lines.map((line) => line.raw)].join("\n");
}

/** The hunks between the last commit and the file now; none when it cannot be split. */
async function hunksOf(
  workspaceRoot: string,
  file: string
): Promise<Array<WorkspaceDiffHunk & { text: string }>> {
  const patch = await git(workspaceRoot, [
    "diff",
    "--color=never",
    "--unified=3",
    "HEAD",
    "--",
    file
  ]);
  // Bytes that are no UTF-8 would come back changed.
  if (patch.includes("\uFFFD")) return [];
  const seen = new Map<string, number>();
  return parsePatch(patch).hunks.map((hunk) => {
    const lines = hunk.lines.map((line) => line.raw).join("\n");
    const hash = createHash("sha256").update(lines).digest("hex").slice(0, 16);
    const nth = seen.get(hash) ?? 0;
    seen.set(hash, nth + 1);
    return { ...hunk, id: nth === 0 ? hash : `${hash}-${nth}`, text: textOf(hunk) };
  });
}

/** Places in the committed file where the state before the chat already differed: a line it lost, or the line an addition stands before. */
interface ForeignPlaces {
  removed: number[];
  addedBefore: number[];
}

/** Null when the state before the chat cannot be compared. */
async function foreignPlaces(
  workspaceRoot: string,
  file: string,
  history: ChatFileHistory
): Promise<ForeignPlaces | null> {
  // Newest first: the last one is the file as the chat found it.
  const found = history.versions(file).at(-1);
  if (!found?.existed || !found.snapshotPath) return null;
  const [committed, before] = await Promise.all([
    git(workspaceRoot, ["show", `HEAD:./${file}`]),
    readFile(found.snapshotPath, "utf8")
  ]);
  const unix = (text: string) => text.replaceAll("\r\n", "\n");
  const places: ForeignPlaces = { removed: [], addedBefore: [] };
  let line = 1;
  for (const change of diffLibrary().diffLines(unix(committed), unix(before))) {
    if (change.added) {
      places.addedBefore.push(line);
      continue;
    }
    if (change.removed) {
      for (let at = 0; at < change.count; at += 1) places.removed.push(line + at);
    }
    line += change.count;
  }
  return places;
}

/** Whether the hunk's stretch of the committed file holds one of `places`. */
function touches(hunk: WorkspaceDiffHunk, places: ForeignPlaces): boolean {
  const range = /^@@ -(\d+)(?:,(\d+))? /u.exec(hunk.header);
  if (!range) return true;
  const count = range[2] === undefined ? 1 : Number(range[2]);
  // An empty stretch is named by the line before it.
  const start = Number(range[1]) + (count === 0 ? 1 : 0);
  return (
    places.removed.some((line) => line >= start && line < start + count) ||
    places.addedBefore.some((line) => line >= start && line <= start + count)
  );
}

/** What a changed file offers the commit. With `history`, hunks that carry somebody else's lines say so. */
export async function loadGitCommitHunks(
  workspaceRoot: string,
  file: string,
  history?: ChatFileHistory
): Promise<GitCommitHunks> {
  const target = resolveContainedWorkspacePath(workspaceRoot, file);
  if ("error" in target) return { success: false, error: target.error };
  try {
    const hunks = await hunksOf(workspaceRoot, target.rel);
    const foreign = history ? await foreignPlaces(workspaceRoot, target.rel, history) : undefined;
    return {
      success: true,
      hunks: hunks.map((hunk) => ({
        id: hunk.id,
        text: hunk.text,
        ...(foreign === null || (foreign && touches(hunk, foreign))
          ? { otherChanges: true as const }
          : {})
      }))
    };
  } catch (error) {
    return { success: false, error: unknownErrorMessage(error) };
  }
}

/** The chosen hunks of `part` as one patch; an error when one of them is gone. */
async function chosenPatch(workspaceRoot: string, part: GitCommitPart): Promise<string> {
  const target = resolveContainedWorkspacePath(workspaceRoot, part.path);
  if ("error" in target) throw new Error(target.error);
  const offered = await hunksOf(workspaceRoot, target.rel);
  const wanted = new Set(part.hunks);
  const chosen = offered.filter((hunk) => wanted.has(hunk.id));
  if (chosen.length === 0 || chosen.length < wanted.size) {
    throw new Error(`${target.rel} ${CHANGED_MEANWHILE}`);
  }
  return chosen.map((hunk) => hunk.text).join("\n");
}

/** The patch of each part, for the message draft. */
export async function partPatches(
  workspaceRoot: string,
  parts: readonly GitCommitPart[]
): Promise<Map<string, string>> {
  return new Map(
    await Promise.all(
      parts.map(async (part) => [part.path, await chosenPatch(workspaceRoot, part)] as const)
    )
  );
}

async function indexOfItsOwn(workspaceRoot: string): Promise<string> {
  const name = `mokun-commit-${randomUUID()}`;
  const file = await git(workspaceRoot, ["rev-parse", "--git-path", name]);
  return path.resolve(workspaceRoot, file.trim());
}

/**
 * Commits `paths`, of those in `parts` only the chosen hunks. What is left out stays in the file,
 * uncommitted; what the user staged of other files stays staged.
 */
export async function commitGitParts(
  workspaceRoot: string,
  message: string,
  paths: readonly string[],
  parts: readonly GitCommitPart[]
): Promise<CommitOutcome> {
  let index: string | undefined;
  try {
    // A merge takes each file whole: the rest of a chosen part would count as decided against.
    const whole = paths.filter((file) => !parts.some((part) => part.path === file));
    const state = await mergeStateFor(workspaceRoot, whole);
    if (state.merging) {
      const problem = state.problem ?? { conflicts: [], leftOut: parts.map((part) => part.path) };
      return { success: false, error: unfinishedMergeError(problem), unfinishedMerge: problem };
    }
    const patches = await partPatches(workspaceRoot, parts);
    index = await indexOfItsOwn(workspaceRoot);
    const env = { GIT_INDEX_FILE: index };
    const run = (args: string[]) =>
      runHostProgram("git", args, {
        cwd: workspaceRoot,
        learn: gitDeadline(args[0] ?? "git", 30_000),
        env
      });
    await run(["read-tree", "HEAD"]);
    if (whole.length > 0) await run(["add", "--", ...whole]);
    for (const [file, patch] of patches) {
      await applyPatch(workspaceRoot, { file, body: patch, args: ["--cached"], env });
    }
    const outcome = await commitIndex(workspaceRoot, message, index);
    if (!outcome.success) return outcome;
    await followCommit(workspaceRoot, paths);
    return { ...outcome, commits: [{ hash: await refTip(workspaceRoot, "HEAD") }] };
  } catch (error) {
    return { success: false, error: gitErrorDetail(error) };
  } finally {
    if (index) await Promise.all([index, `${index}.lock`].map((file) => rm(file, { force: true })));
  }
}

/** The user's index takes the committed files as committed, as `git commit -- <paths>` does. */
async function followCommit(workspaceRoot: string, paths: readonly string[]): Promise<void> {
  try {
    await runHostProgram("git", ["reset", "--quiet", "HEAD", "--", ...paths], {
      cwd: workspaceRoot,
      learn: gitDeadline("reset", 30_000)
    });
  } catch (error) {
    noteSuppressedError("workspace-git-commit-parts.followCommit", error, "best-effort");
  }
}
