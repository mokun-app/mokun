/**
 * Merging a finished sub-agent's worktree back into the parent, and the report
 * of what was left out.
 */

import path from "node:path";

import { hostGitBuffer } from "../../workspace/host-git.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import type { SubAgentWorktree } from "./sub-agent-worktree.js";
import {
  collectChangedEntries,
  git,
  isTaggedCache,
  type ChangedEntries
} from "./sub-agent-worktree-changes.js";
import {
  compareBudget,
  entryRoots,
  linkTargetRefusal,
  MergeRefusal,
  readEntry,
  sameEntry,
  unmergedInFolder,
  writeEntry,
  type EntryRoots,
  type WorktreeEntry
} from "./sub-agent-worktree-entries.js";

export interface SubAgentMergeTarget {
  /**
   * Called before each parent write / delete (checkpoint plane). A
   * `{ status: "failed" }` answer means no restorable pre-image: the file is
   * not written (fail closed, like every tool write).
   */
  recordBeforeWrite?: (relativePath: string) => unknown;
  recordAfterWrite?: (relativePath: string) => void;
}

export type SubAgentMergeConflictReason =
  /** The parent changed the file since the spawn. */
  | "parent-changed"
  /** A git-ignored file the parent already has its own version of. */
  | "ignored-exists"
  /** A git-ignored folder, too large to merge file by file, holding what the parent does not. */
  | "ignored-bulk"
  /** A permission, settings, hook, agent or connector file: only the user changes it. */
  | "consent"
  /** No undo snapshot could be taken. */
  | "checkpoint"
  /** A link (or a folder through one) that leaves the workspace — never followed. */
  | "unsafe-link"
  /** A folder / nested repository / special file on one side. */
  | "unsupported"
  /** Reading or writing this entry failed; the rest of the merge went on. */
  | "error";

export interface SubAgentMergeResult {
  applied: string[];
  /** Entries NOT applied whose worktree version must stay readable (keep the worktree). */
  conflicts: Array<{
    path: string;
    theirs: string;
    reason: SubAgentMergeConflictReason;
    detail?: string;
  }>;
  /** Git-ignored cache folders, tagged as such: not merged, and no reason to keep the worktree. */
  skipped: Array<{ path: string; reason: "cache-tagged"; files: number }>;
}

async function baseEntry(worktree: SubAgentWorktree, relative: string): Promise<WorktreeEntry> {
  const listing = await git(worktree.root, ["ls-tree", "-z", worktree.baseCommit, "--", relative]);
  const match = /^(\d+) (\w+) ([0-9a-f]+)\t/.exec(listing);
  if (!match) return null; // Not in the base commit: the sub-agent created it.
  const [, mode, type, sha] = match;
  if (type !== "blob") throw new MergeRefusal("unsupported", "a nested repository in the base");
  const { stdout } = await hostGitBuffer(["cat-file", "blob", sha!], {
    cwd: worktree.root,
    maxBuffer: 256 * 1024 * 1024
  });
  const data = Buffer.from(stdout);
  return mode === "120000"
    ? { kind: "link", target: data.toString("utf8") }
    : { kind: "file", data, mode: mode === "100755" ? 0o755 : 0o644 };
}

/**
 * Whether the parent's entry is still what the base commit holds. The blob has
 * the object form of a file and the workspace its working form (line endings,
 * clean filters), so differing bytes are hashed the way git would store them.
 */
async function parentIsAtBase(
  worktree: SubAgentWorktree,
  relative: string,
  parentNow: WorktreeEntry
): Promise<boolean> {
  const base = await baseEntry(worktree, relative);
  if (sameEntry(base, parentNow)) return true;
  if (base?.kind !== "file" || parentNow?.kind !== "file") return false;
  const stored = await git(worktree.root, ["rev-parse", `${worktree.baseCommit}:${relative}`]);
  const hashed = await git(
    worktree.repoRoot,
    ["hash-object", `--path=${relative}`, "--stdin"],
    parentNow.data
  );
  return hashed.trim() === stored.trim();
}

/** One merge in progress: where it reads, where it writes and what it has collected. */
interface MergeRun {
  worktree: SubAgentWorktree;
  target: SubAgentMergeTarget;
  result: SubAgentMergeResult;
  parent: EntryRoots;
  mine: EntryRoots;
}

function addConflict(
  run: MergeRun,
  relative: string,
  reason: SubAgentMergeConflictReason,
  detail?: string
): void {
  const { worktree } = run;
  run.result.conflicts.push({
    path: relative,
    theirs: path.relative(worktree.repoRoot, path.join(worktree.root, relative)),
    reason,
    ...(detail ? { detail } : {})
  });
}

function skipCache(run: MergeRun, relative: string, files: number): void {
  run.result.skipped.push({ path: relative, reason: "cache-tagged", files });
}

/** Ignored folders too large to merge file by file: a tagged cache is skipped, anything the parent lacks is a conflict. */
async function settleBulkFolders(run: MergeRun, bulk: ChangedEntries["bulk"]): Promise<void> {
  const budget = compareBudget();
  for (const folder of bulk) {
    try {
      if (await isTaggedCache(run.mine, folder.path)) skipCache(run, folder.path, folder.files);
      else {
        const reason = await unmergedInFolder(run.mine, run.parent, folder.path, budget);
        if (reason) addConflict(run, folder.path, "ignored-bulk", reason);
      }
    } catch (error) {
      addConflict(run, folder.path, "error", unknownErrorMessage(error));
    }
  }
}

/** Consent files never merge: one that differs from the parent's is reported. */
async function reportConsentEntries(run: MergeRun, consent: readonly string[]): Promise<void> {
  for (const relative of consent) {
    try {
      if (!sameEntry(await readEntry(run.mine, relative), await readEntry(run.parent, relative))) {
        addConflict(run, relative, "consent");
      }
    } catch (error) {
      addConflict(run, relative, "consent", unknownErrorMessage(error));
    }
  }
}

async function mergeChangedEntry(run: MergeRun, relative: string, ignored: boolean): Promise<void> {
  const { worktree, target, parent, mine } = run;
  const ours = await readEntry(mine, relative);
  if (ours?.kind === "link") {
    const refusal = linkTargetRefusal(parent, relative, ours.target);
    if (refusal) throw new MergeRefusal("unsafe-link", refusal);
  }
  const parentNow = await readEntry(parent, relative);
  if (ignored) {
    // Unknown parent state at spawn: an existing different copy is never overwritten.
    if (sameEntry(ours, parentNow)) return;
    if (await isTaggedCache(mine, path.dirname(relative))) {
      skipCache(run, relative, 1);
      return;
    }
    if (parentNow !== null) {
      addConflict(run, relative, "ignored-exists");
      return;
    }
  } else if (!(await parentIsAtBase(worktree, relative, parentNow))) {
    addConflict(run, relative, "parent-changed");
    return;
  }
  const coverage = target.recordBeforeWrite?.(relative) as { status?: string } | undefined;
  if (coverage?.status === "failed") {
    addConflict(run, relative, "checkpoint");
    return;
  }
  await writeEntry(parent, relative, ours);
  target.recordAfterWrite?.(relative);
  run.result.applied.push(relative);
}

/**
 * Write every file the sub-agent changed back into the parent; parent edits
 * since spawn win. Each entry stands alone: a refusal or failure is reported
 * and the merge goes on.
 */
export async function mergeSubAgentWorktree(
  worktree: SubAgentWorktree,
  target: SubAgentMergeTarget
): Promise<SubAgentMergeResult> {
  let changed: ChangedEntries;
  try {
    changed = await collectChangedEntries(worktree);
  } catch (error) {
    // Nothing could be read, so nothing is merged: the worktree stays for the parent.
    worktree.unmerged = [
      {
        path: ".",
        theirs: path.relative(worktree.repoRoot, worktree.root),
        reason: "error",
        detail: unknownErrorMessage(error)
      }
    ];
    return { applied: [], conflicts: worktree.unmerged, skipped: [] };
  }
  const result: SubAgentMergeResult = { applied: [], conflicts: [], skipped: [] };
  worktree.unmerged = result.conflicts;
  const run: MergeRun = {
    worktree,
    target,
    result,
    parent: entryRoots(worktree.repoRoot),
    mine: entryRoots(worktree.root)
  };
  for (const entry of changed.unreadable) addConflict(run, entry.path, "error", entry.detail);
  await settleBulkFolders(run, changed.bulk);
  await reportConsentEntries(run, changed.consent);
  const entries = [
    ...changed.tracked.map((relative) => [relative, false] as const),
    ...changed.ignored.map((relative) => [relative, true] as const)
  ];
  for (const [relative, ignored] of entries) {
    try {
      await mergeChangedEntry(run, relative, ignored);
    } catch (error) {
      if (error instanceof MergeRefusal) addConflict(run, relative, error.reason, error.message);
      else addConflict(run, relative, "error", unknownErrorMessage(error));
    }
  }
  return result;
}

const CONFLICT_COPY: Record<SubAgentMergeConflictReason, string> = {
  "parent-changed": "you changed this file while it worked",
  "ignored-exists": "your workspace has its own copy of this git-ignored file",
  "ignored-bulk": "git-ignored folder",
  consent: "only the user changes it",
  checkpoint: "no undo snapshot could be taken",
  "unsafe-link": "refused, link not followed",
  unsupported: "not a plain file",
  error: "could not be merged"
};

/**
 * Report lines listed per section, at most (the rest is counted).
 * @provenance cap
 */
const MAX_REPORTED_LINES = 40;

function capped(lines: string[]): string[] {
  if (lines.length <= MAX_REPORTED_LINES) return lines;
  return [
    ...lines.slice(0, MAX_REPORTED_LINES),
    `- … and ${lines.length - MAX_REPORTED_LINES} more`
  ];
}

/** Report lines the parent model reads after the merge. */
export function formatSubAgentMerge(result: SubAgentMergeResult): string {
  const sections: string[] = [];
  const folders = result.conflicts.filter((conflict) => conflict.reason === "ignored-bulk");
  const consent = result.conflicts.filter((conflict) => conflict.reason === "consent");
  const files = result.conflicts.filter(
    (conflict) => conflict.reason !== "ignored-bulk" && conflict.reason !== "consent"
  );
  if (files.length > 0) {
    const lines = files.map((conflict) => {
      const why = conflict.detail
        ? `${CONFLICT_COPY[conflict.reason]}: ${conflict.detail}`
        : CONFLICT_COPY[conflict.reason];
      return `- ${conflict.path} (its version: ${conflict.theirs}; ${why})`;
    });
    sections.push(
      "[worktree merge] The sub-agent's versions of these files were NOT applied. " +
        "Compare and merge them yourself:\n" +
        capped(lines).join("\n")
    );
  }
  if (consent.length > 0) {
    const lines = consent.map((entry) => `- ${entry.path} (its version: ${entry.theirs})`);
    sections.push(
      "[worktree merge] Not taken over: files that grant or run something (permissions, " +
        "settings, hooks and their scripts, agents, connectors) are the user's to change:\n" +
        capped(lines).join("\n")
    );
  }
  if (folders.length > 0) {
    const lines = folders.map(
      (folder) => `- ${folder.path} (in ${folder.theirs}; ${folder.detail})`
    );
    sections.push(
      "[worktree merge] Git-ignored folders were not merged. The sub-agent's worktree is kept " +
        "because of them:\n" +
        capped(lines).join("\n")
    );
  }
  if ((result.skipped ?? []).length > 0) {
    const lines = result.skipped.map(
      (entry) => `- ${entry.path} (git-ignored cache folder, tagged CACHEDIR.TAG)`
    );
    sections.push(
      "[worktree merge] Not merged — regenerate in your workspace if you need them:\n" +
        capped(lines).join("\n")
    );
  }
  return sections.join("\n\n");
}
