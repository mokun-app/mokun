/**
 * Git strip: the one-line repository summary every code-mode client shows
 * above the composer (repo, branch, uncommitted +/− lines, the branch's pull
 * request and its CI state). The runtime reads git and `gh`; clients only
 * render the `gitStrip` wire scalar and send `runGitStripAction`.
 *
 * Two cadences: the local read (cheap, git only) follows workspace changes
 * and session focus; the PR read (network, `gh`) polls — fast while checks
 * run, slow otherwise — so CI turning red reaches the strip without a turn.
 */

import { execFile as execFileCallback } from "node:child_process";
import { lstat, open } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { readPullRequestStatus, type PullRequestStatus } from "../tools/git/git-pr-tools.js";
import type { PullRequestCareView } from "../agent/pull-request-care/pull-request-care-service.js";
import {
  unfinishedGitOperation,
  type GitUnfinishedOperation
} from "../tools/git/git-unfinished.js";
import { nextPullRequestPollMs } from "../tools/git/git-pr-poll.js";
import { gitDeadline } from "../platform/learned-exec.js";
import { hostGitLearned } from "../workspace/host-git.js";
import { unknownErrorMessage, noteSuppressedError } from "../utils/unknown-error.js";

const execFile = promisify(execFileCallback);

/**
 * Bound on the local `gh --version` probe: it touches no network, the value
 * only keeps a hung binary from holding the strip.
 * @provenance cap
 */
const GH_VERSION_PROBE_TIMEOUT_MS = 5000;

export interface GitStripSnapshot {
  root: string;
  repoName: string;
  /** null when HEAD is detached. */
  branch: string | null;
  /** The rebase, merge, pick or revert git is in the middle of. */
  unfinished?: GitUnfinishedOperation;
  additions: number;
  deletions: number;
  changedFiles: number;
  hasRemote: boolean;
  /** Commits not on the upstream yet; null without an upstream. */
  ahead: number | null;
  ghAvailable: boolean;
  pullRequest: PullRequestStatus | null;
  /** The pull request the shown chat looks after; absent when it looks after none. */
  care?: PullRequestCareView;
  /** Another chat looks after this pull request, so this one is not offered to. */
  careElsewhere?: true;
}

type GitStripLocal = Omit<
  GitStripSnapshot,
  "ghAvailable" | "pullRequest" | "care" | "careElsewhere"
>;

async function git(root: string, args: string[], timeout = 8000): Promise<string> {
  // `args[0]` is a literal git verb at every call site.
  const { stdout } = await hostGitLearned(
    args,
    { cwd: root, maxBuffer: 8 * 1024 * 1024 },
    gitDeadline(args[0] ?? "git", timeout)
  );
  return stdout;
}

async function gitOrNull(root: string, args: string[]): Promise<string | null> {
  try {
    return await git(root, args);
  } catch (error) {
    noteSuppressedError("workspace-git-strip.gitOrNull", error, "probe");
    // A failing probe (no HEAD, no upstream) is an answer, not an error.
    return null;
  }
}

/** Sum `git diff --numstat` rows; binary rows ("-\t-") count as a changed file only. */
export function sumNumstat(output: string): {
  additions: number;
  deletions: number;
  files: number;
} {
  let additions = 0;
  let deletions = 0;
  let files = 0;
  for (const line of output.split("\n")) {
    const [added, removed] = line.split("\t");
    if (added === undefined || removed === undefined) continue;
    files += 1;
    additions += Number.parseInt(added, 10) || 0;
    deletions += Number.parseInt(removed, 10) || 0;
  }
  return { additions, deletions, files };
}

const UNTRACKED_FILE_LIMIT = 300; // @provenance cap
const UNTRACKED_BYTE_LIMIT = 512 * 1024; // @provenance cap

async function countTextLines(absPath: string): Promise<number> {
  // `open` blocks on a FIFO and follows a symlink out of the tree.
  if (!(await lstat(absPath)).isFile()) return 0;
  const handle = await open(absPath, "r");
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size === 0 || stat.size > UNTRACKED_BYTE_LIMIT) return 0;
    const buffer = Buffer.alloc(stat.size);
    await handle.read(buffer, 0, stat.size, 0);
    if (buffer.subarray(0, 8192).includes(0)) return 0;
    let lines = 0;
    for (const byte of buffer) if (byte === 10) lines += 1;
    return buffer[buffer.length - 1] === 10 ? lines : lines + 1;
  } finally {
    await handle.close();
  }
}

/** New files count as added lines, like the diff a PR will show. */
async function untrackedStats(root: string): Promise<{ additions: number; files: number }> {
  const listing = await gitOrNull(root, ["ls-files", "--others", "--exclude-standard", "-z"]);
  if (!listing) return { additions: 0, files: 0 };
  const files = listing.split("\0").filter(Boolean);
  let additions = 0;
  for (const rel of files.slice(0, UNTRACKED_FILE_LIMIT)) {
    try {
      additions += await countTextLines(path.join(root, rel));
    } catch (error) {
      console.warn(`[git-strip] counting ${rel} failed: ${unknownErrorMessage(error)}`);
    }
  }
  return { additions, files: files.length };
}

/** Repository name: the main checkout's folder, also for a linked worktree. Git names `commonDir` from `root`. */
function repoNameFrom(root: string, topLevel: string, commonDir: string | null): string {
  const common = commonDir?.trim();
  if (common) {
    const abs = path.resolve(root, common);
    if (path.basename(abs) === ".git") return path.basename(path.dirname(abs));
  }
  return path.basename(topLevel);
}

/** Local half of the strip, or null when `root` is not inside a git work tree. */
export async function readGitStripLocal(root: string): Promise<GitStripLocal | null> {
  const topLevel = (await gitOrNull(root, ["rev-parse", "--show-toplevel"]))?.trim();
  if (!topLevel) return null;
  const [branchOut, commonDir, remotes, aheadOut, unfinished] = await Promise.all([
    // Names the branch before its first commit too; nothing when HEAD is detached.
    gitOrNull(root, ["symbolic-ref", "--short", "--quiet", "HEAD"]),
    gitOrNull(root, ["rev-parse", "--git-common-dir"]),
    gitOrNull(root, ["remote"]),
    gitOrNull(root, ["rev-list", "--count", "@{u}..HEAD"]),
    unfinishedGitOperation(root, (args) => gitOrNull(root, args))
  ]);
  const hasHead = (await gitOrNull(root, ["rev-parse", "--verify", "--quiet", "HEAD"])) !== null;
  const tracked = sumNumstat(
    (await gitOrNull(
      root,
      // `--relative`: a folder inside a larger repository counts its own files, as its commit does.
      ["diff", hasHead ? "HEAD" : "--cached", "--numstat", "--relative"]
    )) ?? ""
  );
  const untracked = await untrackedStats(root);
  const branch = branchOut?.trim();
  return {
    root,
    repoName: repoNameFrom(root, topLevel, commonDir),
    branch: branch || null,
    ...(unfinished ? { unfinished } : {}),
    additions: tracked.additions + untracked.additions,
    deletions: tracked.deletions,
    changedFiles: tracked.files + untracked.files,
    hasRemote: Boolean(remotes?.trim()),
    ahead: aheadOut === null ? null : Number.parseInt(aheadOut.trim(), 10) || 0
  };
}

let ghAvailability: Promise<boolean> | undefined;

/** `gh` on PATH (probed once per process). */
export function isGhAvailable(): Promise<boolean> {
  ghAvailability ??= execFile("gh", ["--version"], { timeout: GH_VERSION_PROBE_TIMEOUT_MS }).then(
    () => true,
    () => false
  );
  return ghAvailability;
}

export const GIT_STRIP_LOCAL_DEBOUNCE_MS = 400; // @provenance design

export interface GitStripMonitorOptions {
  /** Root of the focused code session, or null when no strip applies (chat mode, no session). */
  resolveRoot: () => string | null;
  onChange: () => void;
}

/** Keeps the focused session's strip current; one per runtime process. */
export class GitStripMonitor {
  /** The last strip of each root: a chat shown again starts from its own, never from another's. */
  private readonly strips = new Map<string, GitStripSnapshot>();
  /** The root the pull request timer runs for. */
  private polledRoot: string | null = null;
  private localTimer: ReturnType<typeof setTimeout> | undefined;
  private prTimer: ReturnType<typeof setTimeout> | undefined;
  private generation = 0;
  private disposed = false;

  constructor(private readonly options: GitStripMonitorOptions) {}

  /** The strip of the shown root; null until it was read once. */
  current(): GitStripSnapshot | null {
    const root = this.options.resolveRoot();
    return root ? (this.strips.get(root) ?? null) : null;
  }

  /** Re-read the local half soon (debounced); the PR half follows when the branch moved. */
  refresh(): void {
    if (this.disposed) return;
    if (this.localTimer) clearTimeout(this.localTimer);
    this.localTimer = setTimeout(() => void this.readLocal(), GIT_STRIP_LOCAL_DEBOUNCE_MS);
    this.localTimer.unref?.();
  }

  /** Re-read the PR now (after a push, a PR create, or a strip action). */
  refreshPullRequest(): void {
    if (this.disposed) return;
    this.schedulePullRequest(0);
  }

  dispose(): void {
    this.disposed = true;
    if (this.localTimer) clearTimeout(this.localTimer);
    if (this.prTimer) clearTimeout(this.prTimer);
  }

  private publish(next: GitStripSnapshot): void {
    if (JSON.stringify(next) === JSON.stringify(this.strips.get(next.root))) return;
    this.strips.set(next.root, next);
    this.options.onChange();
  }

  private clear(root: string | null): void {
    if (this.prTimer) clearTimeout(this.prTimer);
    this.prTimer = undefined;
    this.polledRoot = null;
    if (root && this.strips.delete(root)) this.options.onChange();
  }

  private async readLocal(): Promise<void> {
    const generation = ++this.generation;
    const root = this.options.resolveRoot();
    let local: GitStripLocal | null = null;
    try {
      local = root ? await readGitStripLocal(root) : null;
    } catch (error) {
      console.warn(`[git-strip] local read failed: ${unknownErrorMessage(error)}`);
    }
    if (generation !== this.generation || this.disposed) return;
    if (!local) return this.clear(root);
    const previous = this.strips.get(local.root);
    const sameBranch = previous?.branch === local.branch;
    const ghAvailable = local.hasRemote ? await isGhAvailable() : false;
    if (generation !== this.generation || this.disposed) return;
    this.publish({
      ...local,
      ghAvailable,
      pullRequest: sameBranch ? (previous?.pullRequest ?? null) : null
    });
    // What was known of a root shown again may be old by now.
    const known = sameBranch && this.polledRoot === local.root;
    this.polledRoot = local.root;
    if (!known || !this.prTimer)
      this.schedulePullRequest(known ? nextPullRequestPollMs(previous.pullRequest) : 0);
  }

  private schedulePullRequest(delayMs: number): void {
    if (this.prTimer) clearTimeout(this.prTimer);
    this.prTimer = setTimeout(() => void this.readPullRequest(), delayMs);
    this.prTimer.unref?.();
  }

  private async readPullRequest(): Promise<void> {
    this.prTimer = undefined;
    const current = this.current();
    if (!current || !current.ghAvailable || !current.branch) return;
    let pullRequest: PullRequestStatus | null = current.pullRequest;
    try {
      pullRequest = await readPullRequestStatus(current.root);
    } catch (error) {
      // Offline / unauthenticated gh: keep the last answer, retry on the slow cadence.
      console.warn(`[git-strip] PR read failed: ${unknownErrorMessage(error)}`);
    }
    if (this.disposed) return;
    const latest = this.strips.get(current.root);
    if (latest?.branch !== current.branch) return;
    this.publish({ ...latest, pullRequest });
    // Another root is shown by now: the timer is its own.
    if (this.polledRoot !== current.root) return;
    this.schedulePullRequest(nextPullRequestPollMs(pullRequest));
  }
}
