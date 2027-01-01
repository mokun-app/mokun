/**
 * Which files of a command's changes git only brought along: a merge, a pull or a branch switch
 * writes files that somebody committed before the command ran. They are on disk and a restore
 * takes them back, but they are not the run's work.
 */

import path from "node:path";

import { gitDeadline } from "../platform/learned-exec.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { lstatOrNull } from "./checkpoint-entry.js";
import { runGit, type GhostRepo } from "./shell-ghost-git.js";

/** Where the user's checkout stood when a command started. */
export interface CheckoutBefore {
  head: string;
  startedAt: number;
}

/** A file the command changed; `before`: the blob it was, null when there was none. */
export interface ChangedBlob {
  rel: string;
  before: string | null;
}

/** Commits looked at; of a longer history the newest count, and its files equal one of them. @provenance cap */
const MAX_COMMITS = 5_000;

async function read(repo: GhostRepo, args: string[], input?: string): Promise<string> {
  const run = await runGit(args, {
    cwd: repo.workTree,
    env: { GIT_NO_LAZY_FETCH: "1" },
    learn: gitDeadline(`arrivals-${args[0]}`, 10_000),
    ...(input !== undefined ? { input } : {})
  });
  if (run.code !== 0) throw new Error(`git ${args[0]} failed: ${run.stderr.trim()}`);
  return run.stdout;
}

/** "" when the name stands for no commit. */
async function commitOf(repo: GhostRepo, name: string): Promise<string> {
  const run = await runGit(["rev-parse", "--verify", "-q", `${name}^{commit}`], {
    cwd: repo.workTree,
    learn: gitDeadline("arrivals-rev-parse", 10_000)
  });
  return run.code === 0 ? run.stdout.trim() : "";
}

/** Null outside a repository and before its first commit. */
export async function checkoutBefore(repo: GhostRepo): Promise<CheckoutBefore | null> {
  const startedAt = Date.now();
  const head = await commitOf(repo, "HEAD");
  return head ? { head, startedAt } : null;
}

/** The newest commits the checkout gained that are older than the command. A merge that stopped at a conflict counts. */
async function gainedCommits(repo: GhostRepo, before: CheckoutBefore): Promise<string[]> {
  const [head, merging] = await Promise.all([commitOf(repo, "HEAD"), commitOf(repo, "MERGE_HEAD")]);
  const tips = [head, merging].filter((tip) => tip !== "" && tip !== before.head);
  if (tips.length === 0) return [];
  const log = await read(repo, [
    "log",
    "--format=%ct %H %P",
    `--max-count=${MAX_COMMITS}`,
    ...tips,
    `^${before.head}`,
    "--"
  ]);
  const startSecond = Math.floor(before.startedAt / 1000);
  const older = log.split("\n").flatMap((line) => {
    const [time, commit, ...parents] = line.split(" ").filter(Boolean);
    return commit && Number(time) < startSecond ? [{ commit, parents }] : [];
  });
  const inner = new Set(older.flatMap(({ parents }) => parents));
  return older.map(({ commit }) => commit).filter((commit) => !inner.has(commit));
}

/**
 * Where a switch to an older branch went back to: what it shares with the commit
 * it left. A branch still holds that commit, so nothing was thrown away; a reset
 * leaves it on none, and its files stay changes.
 */
async function switchedBackTo(repo: GhostRepo, before: CheckoutBefore): Promise<string[]> {
  const head = await commitOf(repo, "HEAD");
  if (head === "" || head === before.head) return [];
  const holders = ["--count=1", `--contains=${before.head}`, "refs/heads", "refs/remotes"];
  if ((await read(repo, ["for-each-ref", ...holders])).trim() === "") return [];
  const shared = await runGit(["merge-base", "--all", head, before.head], {
    cwd: repo.workTree,
    learn: gitDeadline("arrivals-merge-base", 10_000)
  });
  // Two histories without a common commit: git says so with an exit code of its own.
  if (shared.code !== 0) return [];
  return shared.stdout.split("\n").filter((commit) => commit !== "" && commit !== before.head);
}

/** The blob of every `commit:path`, "" where the commit has none. */
async function blobsAt(repo: GhostRepo, names: readonly string[]): Promise<string[]> {
  const out = await read(
    repo,
    ["cat-file", "--batch-check=%(objectname)"],
    `${names.join("\n")}\n`
  );
  const lines = out.split("\n");
  return names.map((_, index) => {
    const line = lines[index] ?? "";
    return /^[0-9a-f]{40,64}$/u.test(line) ? line : "";
  });
}

/** What is on disk now: "" for nothing, null for what is no plain file. */
async function blobsOnDisk(
  repo: GhostRepo,
  files: readonly string[]
): Promise<Array<string | null>> {
  const stats = files.map((rel) => lstatOrNull(path.join(repo.workTree, ...rel.split("/"))));
  const plain = files.filter((_, index) => stats[index]?.isFile());
  const out =
    plain.length > 0
      ? await read(repo, ["hash-object", "--no-filters", "--stdin-paths"], `${plain.join("\n")}\n`)
      : "";
  const hashes = out.split("\n");
  const byFile = new Map(plain.map((rel, index) => [rel, hashes[index] || null]));
  return files.map((rel, index) => (stats[index] ? (byFile.get(rel) ?? null) : ""));
}

/**
 * Of `changed`, the files that were as committed before the command and are now as in a commit
 * the checkout gained or switched back to. A reset to an earlier commit stays a change.
 */
export async function filesBroughtByGit(
  repo: GhostRepo,
  before: CheckoutBefore | null,
  changed: readonly ChangedBlob[]
): Promise<Set<string>> {
  const files = changed.filter(({ rel }) => !rel.includes("\n"));
  if (!before || files.length === 0) return new Set();
  try {
    const gained = (
      await Promise.all([gainedCommits(repo, before), switchedBackTo(repo, before)])
    ).flat();
    if (gained.length === 0) return new Set();
    const names = files.map(({ rel }) => rel);
    const [now, ...committed] = await Promise.all([
      blobsOnDisk(repo, names),
      ...[before.head, ...gained].map((commit) =>
        blobsAt(
          repo,
          names.map((rel) => `${commit}:${rel}`)
        )
      )
    ]);
    const [old, ...brought] = committed;
    return new Set(
      files
        .filter(
          ({ before: blob }, index) =>
            (blob ?? "") === old![index] && brought.some((blobs) => blobs[index] === now[index])
        )
        .map(({ rel }) => rel)
    );
  } catch (error) {
    noteSuppressedError("shell-ghost-arrivals", error, "best-effort");
    return new Set();
  }
}
