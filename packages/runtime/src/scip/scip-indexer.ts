/**
 * Builds the SCIP index the navigation layer reads.
 *
 * The indexer is a Node CLI (`@sourcegraph/scip-typescript`), resolved and
 * spawned lazily at call time rather than imported. Two reasons: it pulls in the
 * TypeScript compiler, so importing it would put a multi-second load on runtime
 * boot for a feature most turns never touch; and a skipped optional install then
 * degrades to "SCIP unavailable" instead of crashing the runtime — the same
 * treatment `exceljs`/`pptxgenjs` get (see AGENTS.md, bundling gotchas).
 */

import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { lstat, readdir, rename, rm } from "node:fs/promises";
import path from "node:path";

import { openHarnessOwnedDir } from "../tools/workspace-write/harness-fs.js";

import { toolExecEnv } from "../utils/bundled-tools.js";
import { clearScipIndexCache, SCIP_INDEX_RELATIVE_PATH, scipIndexPath } from "./scip-index.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";

/** Indexing a large monorepo is minutes of tsc, not seconds. */
export const DEFAULT_SCIP_INDEX_TIMEOUT_MS = 10 * 60 * 1000;

export interface ScipIndexBuildResult {
  success: boolean;
  outputPath: string;
  durationMs: number;
  error?: string | undefined;
  stderrTail?: string | undefined;
}

/**
 * Absolute path to the indexer entry point, or null when it is not installed.
 *
 * Resolution is relative to this module so a workspace's own (possibly absent,
 * possibly mismatched) node_modules is never consulted for a runtime tool.
 */
export function resolveScipIndexerEntry(): string | null {
  try {
    const require = createRequire(import.meta.url);
    return require.resolve("@sourcegraph/scip-typescript/dist/src/main.js");
  } catch (error) {
    noteSuppressedError("scip-indexer.resolveScipIndexerEntry", error, "probe");
    return null;
  }
}

export async function buildScipIndex(options: {
  workspaceRoot: string;
  /** tsconfig-less projects still index when this is on. */
  inferTsconfig?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<ScipIndexBuildResult> {
  const started = Date.now();
  const outputPath = scipIndexPath(options.workspaceRoot);
  const entry = resolveScipIndexerEntry();
  if (!entry) {
    return {
      success: false,
      outputPath,
      durationMs: 0,
      error:
        "SCIP indexer is not installed (@sourcegraph/scip-typescript). Cross-file navigation falls back to the language server."
    };
  }

  // The child opens its output with a link-following open: it writes a fresh
  // sibling and the rename below replaces (never follows) a planted link.
  let outputDir: string;
  try {
    outputDir = await openHarnessOwnedDir(
      options.workspaceRoot,
      path.relative(options.workspaceRoot, path.dirname(outputPath))
    );
  } catch (error) {
    return {
      success: false,
      outputPath,
      durationMs: Date.now() - started,
      error: `Cannot write the SCIP index under ${path.dirname(SCIP_INDEX_RELATIVE_PATH)}: ${unknownErrorMessage(error)}`
    };
  }
  await removeStaleIndexTemps(outputDir, staleIndexTempAgeMs(options.timeoutMs));
  const tempPath = path.join(outputDir, `index.${randomBytes(6).toString("hex")}.scip.tmp`);
  const inferTsconfig =
    options.inferTsconfig !== false &&
    !(await isLink(path.join(options.workspaceRoot, "tsconfig.json")));

  const args = [
    entry,
    "index",
    "--cwd",
    options.workspaceRoot,
    "--output",
    tempPath,
    "--no-progress-bar"
  ];
  if (inferTsconfig) args.push("--infer-tsconfig");

  const result = await runIndexer(args, options, started, outputPath);
  if (result.success) {
    try {
      await rename(tempPath, outputPath);
    } catch (error) {
      await rm(tempPath, { force: true });
      return { ...result, success: false, error: unknownErrorMessage(error) };
    }
  } else {
    await rm(tempPath, { force: true });
  }
  // A rebuild changes the file the navigation cache is keyed on; drop it
  // eagerly so the very next lookup cannot serve the previous commit.
  clearScipIndexCache();
  return result;
}

/**
 * Age past which a sibling temp is a crashed run's. A concurrent build may run
 * under a longer timeout than this one, so a short timeout never shortens it
 * below the default.
 */
export function staleIndexTempAgeMs(timeoutMs: number | undefined): number {
  return Math.max(timeoutMs ?? 0, DEFAULT_SCIP_INDEX_TIMEOUT_MS);
}

const INDEX_TEMP_NAME = /^index\.[0-9a-f]+\.scip\.tmp$/;

/** Remove `index.*.scip.tmp` files in `dir` last written more than `maxAgeMs` ago. */
export async function removeStaleIndexTemps(dir: string, maxAgeMs: number): Promise<void> {
  const names = await readdir(dir).catch((error: unknown) => {
    noteSuppressedError("scip-indexer.removeStaleIndexTemps", error, "best-effort");
    return [] as string[];
  });
  const now = Date.now();
  for (const name of names.filter((entry) => INDEX_TEMP_NAME.test(entry))) {
    const file = path.join(dir, name);
    try {
      if (now - (await lstat(file)).mtimeMs > maxAgeMs) await rm(file, { force: true });
    } catch (error) {
      noteSuppressedError("scip-indexer.removeStaleIndexTemps.entry", error, "best-effort");
    }
  }
}

async function isLink(file: string): Promise<boolean> {
  return lstat(file).then(
    (stat) => stat.isSymbolicLink(),
    () => false
  );
}

function runIndexer(
  args: string[],
  options: { workspaceRoot: string; timeoutMs?: number; signal?: AbortSignal },
  started: number,
  outputPath: string
): Promise<ScipIndexBuildResult> {
  return new Promise<ScipIndexBuildResult>((resolve) => {
    const child = spawn(process.execPath, args, {
      cwd: options.workspaceRoot,
      env: toolExecEnv(),
      stdio: ["ignore", "ignore", "pipe"]
    });

    let stderr = "";
    child.stderr?.on("data", (chunk: Buffer) => {
      // Bounded: a compiler error per file on a broken project would otherwise
      // buffer megabytes of text nobody reads.
      if (stderr.length < 8_000) stderr += chunk.toString();
    });

    let stopReason: "timeout" | "abort" | null = null;
    const stop = (reason: "timeout" | "abort"): void => {
      stopReason ??= reason;
      child.kill("SIGKILL");
    };
    const timer = setTimeout(
      () => stop("timeout"),
      options.timeoutMs ?? DEFAULT_SCIP_INDEX_TIMEOUT_MS
    );
    timer.unref?.();

    const onAbort = (): void => stop("abort");
    if (options.signal?.aborted) onAbort();
    else options.signal?.addEventListener("abort", onAbort, { once: true });

    const finish = (result: Omit<ScipIndexBuildResult, "durationMs" | "outputPath">): void => {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      resolve({ ...result, outputPath, durationMs: Date.now() - started });
    };

    child.on("error", (error) => {
      finish({ success: false, error: error.message });
    });

    child.on("close", (code, signal) => {
      if (signal) {
        finish({
          success: false,
          error:
            stopReason === "abort"
              ? "SCIP indexing was cancelled."
              : stopReason === "timeout"
                ? `SCIP indexing hit its ${options.timeoutMs ?? DEFAULT_SCIP_INDEX_TIMEOUT_MS} ms timeout — the project may be too large.`
                : `SCIP indexer was terminated (${signal}).`,
          stderrTail: tail(stderr)
        });
        return;
      }
      if (code !== 0) {
        finish({
          success: false,
          error: `SCIP indexer exited with code ${code}.`,
          stderrTail: tail(stderr)
        });
        return;
      }
      finish({ success: true });
    });
  });
}

function tail(text: string): string | undefined {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(-800);
}
