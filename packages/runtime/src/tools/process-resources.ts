/**
 * Process-wide resource pools the runtime keeps outside any session scope:
 * background shell tasks, running user-project commands (tests, builds), the workspace change feeds, the file-context watchers,
 * the language servers, the debugged programs, the analysis kernels still exiting, the symbol index writes still waiting out their debounce,
 * the warm Chromium sessions of browser verify / render export, and the
 * learned-deadline latency model (pending samples are written on exit).
 *
 * Every host exit path (GUI server cleanup, `mokun exec`, `mokun agent run`)
 * disposes them through this one call, so a new pool joins one list instead of
 * N entry points. Chokidar watchers are persistent handles: a host that ends by
 * returning instead of `process.exit` never exits while one is open.
 *
 * Idempotent — every disposer drains its registry, so a second call is a no-op
 * and resources created afterwards are still disposed by the next call. Never
 * throws: each failure is logged with its pool name and the rest still run.
 */

import { killLiveUserCommands } from "../sandbox/user-command-supervision.js";
import { sharedLatencyModel } from "../utils/learned-deadline.js";
import { killAllDebugSessions } from "../debugger/debug-session-host.js";
import { shutdownAllLsp } from "../lsp/server-session.js";
import { flushSymbolIndexes } from "../symbols/symbol-index.js";
import { endRuntimeState } from "../utils/session-end.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { disposeAllWarmBrowsers } from "./browser-verify/warm-session.js";
import { killAllShellTasks } from "./shell/shell-task-registry.js";
import { stopAllFileContextWatchers } from "./file-context-watcher.js";
import { analysisKernelsExited } from "./run-analysis/run-analysis-kernel.js";
import { stopAllWorkspaceChangeFeeds } from "./workspace/workspace-change-feed.js";

/**
 * Upper bound for closing warm Chromium. A wedged browser must not hang the
 * host's exit; Playwright's own `exit` hook still kills the child afterwards.
 * @provenance cap
 */
export const WARM_BROWSER_DISPOSE_TIMEOUT_MS = 5_000;

/**
 * Upper bound for the last symbol index writes; a stuck disk must not hang the host's exit.
 * @provenance cap
 */
const SYMBOL_INDEX_FLUSH_TIMEOUT_MS = 2_000;

/**
 * Upper bound for idle analysis kernels to exit on their own, inside the GUI
 * host's 3 s shutdown deadline: a kernel stopped from outside leaves its
 * sandbox's access entries behind (see `AnalysisKernel.dispose`).
 * @provenance cap
 */
const ANALYSIS_KERNEL_EXIT_TIMEOUT_MS = 2_000;

export interface DisposeRuntimeProcessResourcesOptions {
  warmBrowserTimeoutMs?: number;
}

interface ProcessResourcePool {
  name: string;
  dispose: (options: Required<DisposeRuntimeProcessResourcesOptions>) => unknown;
}

const POOLS: readonly ProcessResourcePool[] = [
  {
    name: "shell tasks",
    dispose: () => {
      killAllShellTasks();
      // Only now does nothing write into the folders these releases remove.
      endRuntimeState();
    }
  },
  { name: "user-project commands", dispose: () => killLiveUserCommands() },
  { name: "workspace change feeds", dispose: () => stopAllWorkspaceChangeFeeds() },
  { name: "file-context watchers", dispose: () => stopAllFileContextWatchers() },
  { name: "language servers", dispose: () => shutdownAllLsp() },
  { name: "debugged programs", dispose: () => killAllDebugSessions() },
  {
    name: "symbol indexes",
    dispose: () =>
      settleWithin(flushSymbolIndexes(), SYMBOL_INDEX_FLUSH_TIMEOUT_MS, "symbol indexes")
  },
  {
    name: "warm browsers",
    dispose: ({ warmBrowserTimeoutMs }) =>
      settleWithin(disposeAllWarmBrowsers(), warmBrowserTimeoutMs, "warm browsers")
  },
  {
    name: "analysis kernels",
    dispose: () =>
      settleWithin(analysisKernelsExited(), ANALYSIS_KERNEL_EXIT_TIMEOUT_MS, "analysis kernels")
  },
  { name: "latency model", dispose: () => sharedLatencyModel().flush() }
];

export async function disposeRuntimeProcessResources(
  options: DisposeRuntimeProcessResourcesOptions = {}
): Promise<void> {
  const resolved = {
    warmBrowserTimeoutMs: options.warmBrowserTimeoutMs ?? WARM_BROWSER_DISPOSE_TIMEOUT_MS
  };
  await Promise.all(
    POOLS.map(async (pool) => {
      try {
        await pool.dispose(resolved);
      } catch (error) {
        console.warn(
          `[process-resources] disposing ${pool.name} failed: ${unknownErrorMessage(error)}`
        );
      }
    })
  );
}

async function settleWithin(work: Promise<void>, timeoutMs: number, name: string): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), timeoutMs);
    timer.unref?.();
  });
  try {
    if ((await Promise.race([work, timedOut])) === "timeout") {
      console.warn(
        `[process-resources] ${name} did not close within ${timeoutMs}ms; continuing exit`
      );
    }
  } finally {
    clearTimeout(timer);
  }
}
