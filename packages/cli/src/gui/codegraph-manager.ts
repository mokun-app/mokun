import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import {
  logRuntimeEvent,
  noteSuppressedError,
  workspaceChangeFeed,
  type WorkspaceChangeBatch
} from "@mokun/runtime";

import { buildCodegraphEnv, resolveCodegraphLauncher } from "./codegraph-launch.js";
import { CODEGRAPH_CHILD_TIMEOUT_MS, withCodegraphWriteLock } from "./codegraph-write-lock.js";

/**
 * Quiet time after the last source change before `codegraph sync` runs: a burst of saves or a
 * branch switch becomes one sync.
 * @provenance design
 */
const SYNC_DEBOUNCE_MS = 5000;

/**
 * Spawns codegraph and returns a promise that resolves when it exits (errors
 * ignored). A child still running after `timeoutMs` is killed and the promise
 * resolves, so a hung child never keeps the write lock.
 */
export function spawnCodegraph(
  args: string[],
  timeoutMs: number = CODEGRAPH_CHILD_TIMEOUT_MS
): Promise<void> {
  return new Promise<void>((resolve) => {
    const started = performance.now();
    logRuntimeEvent("codegraph", `${args[0]} start`);
    const launcher = resolveCodegraphLauncher();
    const child = spawn(launcher.command, [...launcher.prefixArgs, ...args], {
      stdio: "ignore",
      env: buildCodegraphEnv()
    });
    const timer = setTimeout(() => {
      console.warn(`[codegraph] ${args[0]} still running after ${timeoutMs}ms — killing it`);
      child.kill("SIGKILL");
      resolve();
    }, timeoutMs);
    timer.unref?.();
    let settled = false;
    const settle = (): void => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      logRuntimeEvent("codegraph", `${args[0]} done`, {
        ms: Math.round(performance.now() - started)
      });
      resolve();
    };
    child.on("close", settle);
    child.on("error", settle);
  });
}

function runCodegraph(workspaceRoot: string, args: string[]): Promise<void> {
  return withCodegraphWriteLock(workspaceRoot, () => spawnCodegraph(args));
}

// ── Startup init / sync ───────────────────────────────────────────────────────

/**
 * Called once when a code-mode workspace opens.
 *
 * - No `.codegraph/codegraph.db` yet → `codegraph init` (idempotent) + `codegraph index -q`
 * - Fully indexed → do nothing at startup; file watcher syncs later changes.
 *
 * Readiness is keyed on the DB file, not the `.codegraph` dir: the write lock
 * below creates the dir, and a dir without a DB still needs the full init.
 * First-time indexing is awaited (behind the write lock) so the MCP server
 * does not open the SQLite DB while a background indexer still holds a lock.
 */
export async function ensureCodegraphReady(workspaceRoot: string): Promise<void> {
  const dbFile = path.join(workspaceRoot, ".codegraph", "codegraph.db");

  try {
    if (!fs.existsSync(dbFile)) {
      // First open of this project (or a crashed init): initialize, then index —
      // under one lock hold, re-checked after the wait: another runtime that held
      // the lock meanwhile has already built the index.
      await withCodegraphWriteLock(workspaceRoot, async () => {
        if (fs.existsSync(dbFile)) return;
        await spawnCodegraph(["init", workspaceRoot]);
        await spawnCodegraph(["index", workspaceRoot, "-q"]);
      });
    }
  } catch (error) {
    // Never crash the server over codegraph availability.
    noteSuppressedError("codegraph-manager.ensureCodegraphReady", error);
  }
}

// ── File-change watcher → auto sync ──────────────────────────────────────────

const SOURCE_EXTS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".py",
  ".go",
  ".rs",
  ".java",
  ".c",
  ".h",
  ".cpp",
  ".hpp",
  ".cc",
  ".cxx",
  ".cs",
  ".php",
  ".rb",
  ".swift",
  ".kt",
  ".kts",
  ".dart",
  ".svelte",
  ".vue",
  ".astro"
]);

/**
 * CodeGraph for a code workspace: a project opened for the first time is indexed
 * now, not on the first send (a large repo outlasts the submit's MCP wait, and
 * that chat would run without CodeGraph), and the index then follows the files.
 */
export function startCodegraphForWorkspace(workspaceRoot: string): () => void {
  void ensureCodegraphReady(workspaceRoot);
  return startCodegraphAutoSync(workspaceRoot);
}

/**
 * Follows the workspace change feed for source file changes and debounces a
 * `codegraph sync -q` call ~5 seconds after the last change.
 *
 * Returns a cleanup function — call it when the server shuts down.
 */
export function startCodegraphAutoSync(workspaceRoot: string): () => void {
  const codegraphDir = path.join(workspaceRoot, ".codegraph");
  let timer: ReturnType<typeof setTimeout> | null = null;
  // In-flight guard: never run two `codegraph sync` children at once. If
  // changes arrive while a sync is running, coalesce them into a single
  // follow-up sync once the current one finishes.
  let syncing = false;
  let resyncQueued = false;

  const runSync = (): void => {
    if (syncing) {
      resyncQueued = true;
      return;
    }
    syncing = true;
    void runCodegraph(workspaceRoot, ["sync", workspaceRoot, "-q"]).finally(() => {
      syncing = false;
      if (resyncQueued) {
        resyncQueued = false;
        runSync();
      }
    });
  };

  const scheduleSync = (): void => {
    // Only sync if the index already exists (init may still be running).
    if (!fs.existsSync(path.join(codegraphDir, "codegraph.db"))) return;

    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      runSync();
    }, SYNC_DEBOUNCE_MS);
    timer.unref?.();
  };

  // An overflowed batch dropped paths, so a source file may be among them.
  const touchesSource = (batch: WorkspaceChangeBatch): boolean =>
    batch.overflow ||
    batch.paths.some(
      (changed) => !changed.startsWith(".codegraph/") && SOURCE_EXTS.has(path.extname(changed))
    );

  const unsubscribe = workspaceChangeFeed(workspaceRoot).onSettled((batch) => {
    if (touchesSource(batch)) scheduleSync();
  });

  return (): void => {
    if (timer) clearTimeout(timer);
    timer = null;
    unsubscribe();
  };
}
