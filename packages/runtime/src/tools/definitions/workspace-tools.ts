import { stat } from "node:fs/promises";
import path from "node:path";
import { ensureHarnessOwnedExclude } from "../../agent/policy/harness-owned-exclude.js";
import {
  describeGitWorkspaceLine,
  describeHarnessSandboxLine,
  describePythonEnvLine,
  describeXcodeToolchainLine
} from "../../agent/session/session-worktree.js";
import { WorkspaceRead } from "../workspace/workspace-read.js";
import { findWorkspaceFiles } from "../workspace/workspace-scan-utils.js";
import { WorkspaceWriteTools, ReadStateTracker } from "../workspace/workspace-write.js";
import { validateSandbox } from "../workspace-write/guards.js";
import { getFileContextWatcher, type SessionReadTrackers } from "../file-context-watcher.js";
import { readPackageJsonShape } from "../project-tooling-probe.js";
import { onSessionEnd } from "../../utils/session-end.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";

export function getWorkspaceReader(root: string, extraRoots: string[] = []): WorkspaceRead {
  return new WorkspaceRead(root, { extraRoots });
}

/**
 * Which session a read/write belongs to. Every session keeps its own record of
 * what it has seen (read-before-write, staleness): one session reading a file
 * never unlocks another session's edit of it. `""` is the session of hosts
 * that run one conversation (headless, tests).
 */
export type ReadStateSessionKey = string;

/** Sessions whose read state a root keeps; the least recently used drops out. */
const MAX_SESSIONS_PER_ROOT = 32; // @provenance cap

class RootSessionReadTrackers implements SessionReadTrackers {
  private readonly trackers = new Map<ReadStateSessionKey, ReadStateTracker>();

  tracker(sessionKey: ReadStateSessionKey): ReadStateTracker {
    let tracker = this.trackers.get(sessionKey);
    if (tracker) {
      this.trackers.delete(sessionKey);
    } else {
      tracker = new ReadStateTracker();
      while (this.trackers.size >= MAX_SESSIONS_PER_ROOT) {
        const oldest = this.trackers.keys().next().value;
        if (oldest === undefined) break;
        this.trackers.delete(oldest);
      }
    }
    this.trackers.set(sessionKey, tracker);
    return tracker;
  }

  peek(sessionKey: ReadStateSessionKey): ReadStateTracker | undefined {
    return this.trackers.get(sessionKey);
  }

  entries(): Iterable<[string, ReadStateTracker]> {
    return this.trackers.entries();
  }

  release(sessionKey: ReadStateSessionKey): void {
    this.trackers.delete(sessionKey);
  }
}

const readStateByRoot = new Map<string, RootSessionReadTrackers>();
const writeToolInstances = new Map<string, WorkspaceWriteTools>();

function rootReadState(root: string): RootSessionReadTrackers {
  const key = path.resolve(root);
  let state = readStateByRoot.get(key);
  if (!state) {
    state = new RootSessionReadTrackers();
    readStateByRoot.set(key, state);
  }
  return state;
}

function writeCacheKey(root: string, extraRoots: string[], sessionKey: string): string {
  return [sessionKey, path.resolve(root), ...extraRoots.map((r) => path.resolve(r)).sort()].join(
    "\0"
  );
}

export function getWriteTools(
  root: string,
  extraRoots: string[],
  sessionKey: ReadStateSessionKey
): WorkspaceWriteTools {
  const tracker = rootReadState(root).tracker(sessionKey);
  const key = writeCacheKey(root, extraRoots, sessionKey);
  let t = writeToolInstances.get(key);
  // A tracker the root dropped (LRU) leaves a write-tools instance bound to a
  // dead record; rebuild it on the live one.
  if (!t || t.tracker !== tracker) {
    t = new WorkspaceWriteTools(root, { tracker, extraRoots });
    writeToolInstances.set(key, t);
  }
  return t;
}

export async function recordWorkspaceRead(
  root: string,
  filePath: string,
  extraRoots: string[],
  sessionKey: ReadStateSessionKey
): Promise<void> {
  const abs = validateSandbox(root, filePath, extraRoots);
  const s = await stat(abs);
  const state = rootReadState(root);
  state.tracker(sessionKey).record(abs, s.mtimeMs);
  getFileContextWatcher(root, state).watchFile(filePath);
}

/** Drop a finished/deleted session's read state everywhere. */
export function releaseWorkspaceReadState(sessionKey: ReadStateSessionKey): void {
  for (const state of readStateByRoot.values()) state.release(sessionKey);
  for (const key of [...writeToolInstances.keys()]) {
    if (key.startsWith(`${sessionKey}\0`)) writeToolInstances.delete(key);
  }
}

onSessionEnd(releaseWorkspaceReadState);

export function notifyWorkspaceAgentEdit(
  root: string,
  filePath: string,
  sessionKey: ReadStateSessionKey
): void {
  const state = rootReadState(root);
  getFileContextWatcher(root, state).notifyAgentEdit(filePath, sessionKey);
  void import("../../symbols/symbol-index.js")
    .then(({ reindexSymbolFile }) => reindexSymbolFile(root, path.resolve(root, filePath)))
    .catch((error: unknown) => {
      noteSuppressedError("workspace-tools.notifyWorkspaceAgentEdit", error, "probe");
    });
}

/**
 * Refresh the workspace summary for context injection.
 */
export async function refreshWorkspaceSummaryFn(workspaceRoot: string): Promise<string> {
  try {
    // Project open detects git here. Exclude harness-owned dirs before the
    // status line, writing the exclude file only when this tree is a repository.
    await ensureHarnessOwnedExclude(workspaceRoot);
    const entries = await findWorkspaceFiles({
      workspaceRoot,
      limit: 140,
      maxDepth: 2,
      filePattern: /./
    });
    let packageName = "(no package.json)";
    const pkg = readPackageJsonShape(workspaceRoot);
    if (pkg) packageName = pkg.name ?? "(unnamed package)";
    const gitLine = await describeGitWorkspaceLine(workspaceRoot);
    const xcodeLine = await describeXcodeToolchainLine();
    const sandboxLine = describeHarnessSandboxLine();
    const pythonLine = describePythonEnvLine(workspaceRoot);
    return [
      "root: " + workspaceRoot,
      "project: " + packageName,
      gitLine,
      xcodeLine,
      ...(pythonLine ? [pythonLine] : []),
      sandboxLine,
      "tree:",
      ...entries
    ]
      .join("\n")
      .slice(0, 14000);
  } catch (error) {
    return `root: ${workspaceRoot}\nworkspace scan failed: ${unknownErrorMessage(error, "unknown")}`;
  }
}

/**
 * Has the agent seen this path in its current form?
 *
 * The read-before-write guard asks the same tracker before letting a write
 * through; this is the read-only form, for callers that need to know whether a
 * *claim* about a file rests on anything.
 *
 * Returns false for anything that does not resolve to a file inside the
 * workspace. Prose contains filenames that are not files, and reporting an
 * imaginary path as "unread" would be worse than staying quiet.
 */
