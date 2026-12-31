/**
 * A writing sub-agent works in its own git worktree.
 *
 * The worktree starts from the parent's CURRENT state — HEAD plus the parent's
 * uncommitted edits and untracked files — committed there as a private base.
 * The sub-agent's tools run against the worktree (`runWithToolWorkspace`), so
 * two agents never write the same file at the same time and a half-finished
 * run never leaves the parent's tree broken. When the run ends, every file the
 * sub-agent changed relative to the base is merged back into the parent
 * through the checkpoint plane (`recordBeforeWrite` before each write, so
 * /rewind covers it). A file the parent ALSO changed since the spawn is a
 * conflict: it is not written, and the report names it with the path of the
 * sub-agent's version inside the kept worktree. The merge (`sub-agent-worktree-merge.ts`) runs on the host,
 * outside the sandbox, so it never follows a link (`sub-agent-worktree-entries.ts`);
 * git-ignored files the sub-agent made are merged or reported as not applied,
 * which keeps the worktree; only a folder tagged as a cache is left behind.
 * Consent files never merge, and of `.mokun/` only what the user keeps does
 * (`sub-agent-worktree-scope.ts`).
 *
 * Not a git repository, or a dirty tree too large to mirror: the sub-agent
 * shares the parent's workspace as before, and its report says so.
 */

import { randomBytes } from "node:crypto";
import { existsSync, lstatSync, readlinkSync, realpathSync, symlinkSync } from "node:fs";
import { copyFile, mkdir, rm } from "node:fs/promises";
import path from "node:path";

import { currentShellTaskOwner } from "../../tools/shell/shell-task-owner.js";
import { openHarnessOwnedDir } from "../../utils/harness-fs.js";
import { isGitRepository } from "../../tools/session-worktree.js";
import { linkDependencyDirs } from "../../tools/worktree-dependency-links.js";
import {
  BASE_COMMIT_SUBJECT,
  git,
  isHarnessPath,
  mirrorMokunContent,
  unmergedInAbandonedWorktree
} from "./sub-agent-worktree-changes.js";
import type { SubAgentMergeResult } from "./sub-agent-worktree-merge.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import {
  forgetWorktreeOwner,
  isWorktreeOwnerGone,
  listOwnedWorktrees,
  markWorktreeKept,
  writeWorktreeOwner
} from "./sub-agent-worktree-owner.js";

const GIT_IDENTITY = ["-c", "user.name=Mokun", "-c", "user.email=mokun@localhost"];
/**
 * Untracked parent files copied into the worktree, at most.
 * @provenance cap
 */
const MAX_MIRRORED_UNTRACKED_FILES = 2_000;

export interface SubAgentWorktree {
  repoRoot: string;
  root: string;
  branch: string;
  /** The commit holding the parent's state at spawn. */
  baseCommit: string;
  /** The conversation and sub-agent it was made for, as far as known. */
  sessionId?: string;
  agentId?: string;
  /** What the last merge left out; recorded when the worktree is kept. */
  unmerged?: SubAgentMergeResult["conflicts"];
}

/** Create the worktree and mirror the parent's working state into a base commit. */
export async function createSubAgentWorktree(
  workspaceRoot: string,
  agentId: string
): Promise<SubAgentWorktree | { skipped: string }> {
  const repoRoot = path.resolve(workspaceRoot);
  if (!(await isGitRepository(repoRoot))) {
    return { skipped: "the workspace is not a git repository" };
  }
  const top = (await git(repoRoot, ["rev-parse", "--show-toplevel"])).trim();
  if (realpathSync(path.resolve(top)) !== realpathSync(repoRoot)) {
    return { skipped: "the workspace is a subfolder of a git repository" };
  }
  const untracked = (await git(repoRoot, ["ls-files", "--others", "--exclude-standard", "-z"]))
    .split("\0")
    .filter((entry) => entry && !entry.endsWith("/") && !isHarnessPath(entry));
  if (untracked.length > MAX_MIRRORED_UNTRACKED_FILES) {
    return { skipped: `${untracked.length} untracked files are too many to mirror` };
  }

  // Unique per call: an earlier worktree of the same agent may still hold unmerged
  // versions (kept on conflict), and another runtime process on this checkout can
  // generate the same agent id. Nothing here ever removes a directory it did not make.
  const short = agentId.replace(/[^A-Za-z0-9]/g, "").slice(0, 12) || "agent";
  const unique = `${short}-${randomBytes(4).toString("hex")}`;
  const root = path.join(repoRoot, ".mokun", "worktrees", `subagent-${unique}`);
  const branch = `mokun/subagent-${unique}`;
  await openHarnessOwnedDir(repoRoot, ".mokun/worktrees");
  await sweepOnce(repoRoot);
  const sessionId = currentShellTaskOwner()?.sessionId;
  const run = { agentId, ...(sessionId ? { sessionId } : {}) };
  writeWorktreeOwner(repoRoot, path.basename(root), run);
  await git(repoRoot, ["worktree", "add", "--detach", root, "HEAD"]);
  const created = { branch: false };
  try {
    const baseCommit = await populateWorktree(repoRoot, root, branch, untracked, created);
    return { repoRoot, root, branch, baseCommit, ...run };
  } catch (error) {
    // A half-built worktree would sit in the user's repo with no owner to settle it.
    await discardPartialWorktree(repoRoot, root, created.branch ? branch : undefined);
    throw error;
  }
}

async function populateWorktree(
  repoRoot: string,
  root: string,
  branch: string,
  untracked: string[],
  created: { branch: boolean }
): Promise<string> {
  const tracked = await git(repoRoot, ["diff", "HEAD", "--binary"]);
  if (tracked.trim()) await git(root, ["apply", "--binary", "--whitespace=nowarn", "-"], tracked);
  for (const relative of untracked) {
    const target = path.join(root, relative);
    await mkdir(path.dirname(target), { recursive: true });
    const source = path.join(repoRoot, relative);
    // A link stays a link: the host never copies a target's bytes into the sandbox's tree.
    if (lstatSync(source).isSymbolicLink()) symlinkSync(readlinkSync(source), target);
    else await copyFile(source, target);
  }
  const mokun = await mirrorMokunContent(repoRoot, root);
  linkDependencyDirs(repoRoot, root);
  await git(root, ["checkout", "-q", "-b", branch]);
  created.branch = true;
  await git(root, ["add", "-A"]);
  // Git ignores most of `.mokun/`: in the base, a change there merges like any other.
  if (mokun.length > 0) {
    await git(root, ["update-index", "--add", "-z", "--stdin"], `${mokun.join("\0")}\0`);
  }
  await git(root, [
    ...GIT_IDENTITY,
    "commit",
    "-q",
    "--no-verify",
    "--allow-empty",
    "-m",
    BASE_COMMIT_SUBJECT
  ]);
  return (await git(root, ["rev-parse", "HEAD"])).trim();
}

async function discardPartialWorktree(
  repoRoot: string,
  root: string,
  createdBranch: string | undefined
): Promise<void> {
  await dropWorktreeDirectory(repoRoot, root);
  if (createdBranch) {
    await git(repoRoot, ["branch", "-D", createdBranch]).catch((error: unknown) =>
      noteSuppressedError("sub-agent-worktree.discard-branch", error, "best-effort")
    );
  }
}

async function dropWorktreeDirectory(repoRoot: string, root: string): Promise<void> {
  forgetWorktreeOwner(repoRoot, path.basename(root));
  try {
    await git(repoRoot, ["worktree", "remove", "--force", root]);
  } catch (error) {
    console.warn(`[sub-agent] could not remove worktree ${root}: ${unknownErrorMessage(error)}`);
    await rm(root, { recursive: true, force: true });
    await git(repoRoot, ["worktree", "prune"]).catch((pruneError: unknown) =>
      noteSuppressedError("sub-agent-worktree.prune", pruneError, "best-effort")
    );
  }
}

export async function removeSubAgentWorktree(worktree: SubAgentWorktree): Promise<void> {
  await dropWorktreeDirectory(worktree.repoRoot, worktree.root);
  await git(worktree.repoRoot, ["branch", "-D", worktree.branch]).catch((error: unknown) =>
    noteSuppressedError("sub-agent-worktree.remove-branch", error, "best-effort")
  );
}

/** The worktree stays for the parent to read; no sweep removes it. */
export function keepSubAgentWorktree(worktree: SubAgentWorktree, conflictPaths: string[]): void {
  const { sessionId, agentId, unmerged } = worktree;
  markWorktreeKept(worktree.repoRoot, path.basename(worktree.root), {
    keptAt: new Date().toISOString(),
    ...(sessionId ? { sessionId } : {}),
    ...(agentId ? { agentId } : {}),
    reasons: conflictPaths.map((conflictPath) => {
      const conflict = unmerged?.find((entry) => entry.path === conflictPath);
      return {
        path: conflictPath,
        ...(conflict ? { reason: conflict.reason } : {}),
        ...(conflict?.detail ? { detail: conflict.detail } : {})
      };
    })
  });
}

/**
 * Settle the worktrees of runtime processes that are provably gone: one that
 * holds nothing the parent lacks is removed with its branch, any other is
 * marked kept for the user to decide. Kept ones, ones of a live owner and ones
 * without an owner record stay as they are. Never throws: a failed sweep is
 * noted and the run goes on. Returns the removed names.
 */
export async function sweepSubAgentWorktrees(repoRoot: string): Promise<string[]> {
  const removed: string[] = [];
  try {
    for (const entry of listOwnedWorktrees(repoRoot)) {
      if (entry.kept || !isWorktreeOwnerGone(entry.owner)) continue;
      const root = path.join(repoRoot, ".mokun", "worktrees", entry.name);
      const branch = `mokun/${entry.name}`;
      const unmerged = existsSync(root)
        ? await unmergedInAbandonedWorktree(repoRoot, root, branch)
        : [];
      if (unmerged.length > 0) {
        markWorktreeKept(repoRoot, entry.name, {
          keptAt: new Date().toISOString(),
          ...entry.owner.run,
          reasons: unmerged.map((left) => ({ ...left, reason: "run-ended-unmerged" }))
        });
        continue;
      }
      await removeSubAgentWorktree({ repoRoot, root, branch, baseCommit: "" });
      removed.push(entry.name);
    }
  } catch (error) {
    noteSuppressedError("sub-agent-worktree.sweep", error, "best-effort");
  }
  return removed;
}

const sweptWorkspaces = new Set<string>();

/** The first worktree of a workspace in this process sweeps its leftovers once. */
async function sweepOnce(repoRoot: string): Promise<void> {
  const key = realpathSync(repoRoot);
  if (sweptWorkspaces.has(key)) return;
  sweptWorkspaces.add(key);
  await sweepSubAgentWorktrees(repoRoot);
}
