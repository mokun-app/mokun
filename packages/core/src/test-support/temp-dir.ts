/**
 * The one way a test creates a temp dir (`@mokun/core/test-support`).
 *
 * Every dir is created under `os.tmpdir()` by default and handed to the installed
 * tracker, which owns its removal. Under Vitest the root setup file
 * (`scripts/test/temp-dir-setup.ts`) installs a tracker that removes a dir when
 * the test that created it finishes (created inside a test or `beforeEach`) or
 * when the file finishes (created in `beforeAll` / at module scope). Without a
 * tracker the dirs are removed at process exit.
 *
 * Deliberately free of any `vitest` import: this module is compiled into the
 * shipped `@mokun/core` dist. `temp-dir.inventory.test.ts` fails when a test
 * calls `mkdtemp` directly instead of this helper.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export interface TempDirTracker {
  track(dir: string): void;
}

const DEFAULT_PREFIX = "mokun-test-";
const TRACKER_KEY = Symbol.for("mokun.test-support.temp-dir-tracker");
// Windows holds handles briefly after close (EBUSY/EPERM/ENOTEMPTY); Node retries those.
const RM_OPTIONS = { recursive: true, force: true, maxRetries: 5, retryDelay: 100 } as const;

type TrackerHost = { [TRACKER_KEY]?: TempDirTracker };

let exitFallback: Set<string> | undefined;

/** Installs the tracker for this process (the Vitest setup file); returns the previous one. */
export function installTempDirTracker(
  tracker: TempDirTracker | undefined
): TempDirTracker | undefined {
  const host = globalThis as TrackerHost;
  const previous = host[TRACKER_KEY];
  if (tracker) host[TRACKER_KEY] = tracker;
  else delete host[TRACKER_KEY];
  return previous;
}

function track(dir: string): string {
  const tracker = (globalThis as TrackerHost)[TRACKER_KEY];
  if (tracker) {
    tracker.track(dir);
    return dir;
  }
  if (!exitFallback) {
    const pending = new Set<string>();
    exitFallback = pending;
    process.once("exit", () => {
      for (const pendingDir of pending) removeTempDirSync(pendingDir);
    });
  }
  exitFallback.add(dir);
  return dir;
}

/** `root` is for a test whose dir must lie elsewhere, e.g. where a sandboxed child sees it. */
export async function makeTempDir(
  prefix: string = DEFAULT_PREFIX,
  root: string = os.tmpdir()
): Promise<string> {
  return track(await mkdtemp(path.join(root, prefix)));
}

export function makeTempDirSync(prefix: string = DEFAULT_PREFIX): string {
  return track(mkdtempSync(path.join(os.tmpdir(), prefix)));
}

export async function removeTempDir(dir: string): Promise<void> {
  await rm(dir, RM_OPTIONS);
}

export function removeTempDirSync(dir: string): void {
  rmSync(dir, RM_OPTIONS);
}
