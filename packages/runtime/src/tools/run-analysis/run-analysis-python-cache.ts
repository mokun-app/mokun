/**
 * Host-owned, stable cache directory for the analysis interpreter's libraries
 * (today: matplotlib's MPLCONFIGDIR — font list cache).
 *
 * matplotlib scans every system font and writes `fontlist-v*.json` on first
 * import when its cache dir is empty. A per-call dir paid that ~10 s scan on
 * every run_analysis call, and pointing it at the plot staging dir leaked the
 * cache file into plot finalize. One persistent dir beside Mokun's other
 * machine-local data (same owner as skill-state / managed LSP) makes the scan
 * a one-time cost and keeps PLOT_DIR plots-only.
 *
 * Only the host-prep phase of the harness (before the audit hook is installed)
 * writes here; model-authored code gets no persistent write channel.
 */

import { mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { getGlobalConfigDirFromEnv } from "@mokun/core";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

/** `~/Library/Application Support/mokun/analysis-cache/matplotlib` on macOS. */
export function getAnalysisMatplotlibCacheDir(): string {
  const homeDir = process.env.HOME || os.homedir() || os.tmpdir();
  return path.join(getGlobalConfigDirFromEnv({ homeDir }), "analysis-cache", "matplotlib");
}

/**
 * Parent of the out dirs the session kernels make for themselves: the one write
 * root they share, so a sandbox that records each write root for good (srt-win
 * on Windows) records one, not one per kernel. Null when it cannot be created.
 */
export function ensureAnalysisKernelRoot(): string | null {
  return ensureAnalysisCacheDir(
    path.join(path.dirname(getAnalysisMatplotlibCacheDir()), "kernels")
  );
}

/**
 * Create the cache dir on the host (outside the OS sandbox) so Seatbelt/bwrap
 * can allow writes into it. Null when it cannot be created — the caller then
 * leaves MPLCONFIGDIR unset (matplotlib falls back to its own temp dir, slow
 * but never inside the plot staging dir).
 */
export function ensureAnalysisCacheDir(dir = getAnalysisMatplotlibCacheDir()): string | null {
  try {
    mkdirSync(dir, { recursive: true });
    return dir;
  } catch (err) {
    console.warn(
      `[run-analysis] analysis cache dir unavailable (${dir}): ${unknownErrorMessage(err)}`
    );
    return null;
  }
}
