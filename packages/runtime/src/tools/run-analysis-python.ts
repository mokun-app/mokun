/**
 * Python engine for run_analysis — pinned CPython + pandas/numpy/openpyxl
 * staged beside the runtime by scripts/stage-python-runtime.mjs
 * (`$MOKUN_RESOURCES/python`, macOS app and Tauri sidecar alike).
 *
 * The model writes a Python program; we run it in a child process under the
 * OS sandbox (no network, writes only to the host-owned OUT_DIR, reads of user
 * data only inside the workspace and granted folders), with CPU /
 * file-size / open-file rlimits, a host-side memory ceiling and a timeout.
 * It may read the workspace and the chat's granted folders (open, pd.read_*,
 * glob) and any document through `read_document(ref)` — a stdin/stdout bridge
 * to the one document plane. Declared `inputs` still arrive preloaded
 * (df/dfs/texts). The answer rides back as one JSON envelope on stdout so
 * print() noise can never corrupt the result channel.
 *
 * Fallback plane: when no bundled runtime exists (dev checkouts, CI), runAnalysis
 * falls back to the legacy JavaScript worker (run-analysis-js.ts). Bundling
 * owner: scripts/stage-python-runtime.mjs + scripts/python-runtime-pin.json.
 */

import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { ensureAnalysisCacheDir } from "./run-analysis-python-cache.js";
import {
  AnalysisKernel,
  type AnalysisKernelConfig,
  type AnalysisKernelHost,
  type AnalysisKernelResult,
  type AnalysisProcessLimits
} from "./run-analysis-kernel.js";
import type { AnalysisDataPayload } from "./run-analysis-load.js";
import { ANALYSIS_PRELOADED_NAMES } from "./run-analysis-python-harness.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

/** A staged python-build-standalone layout (Resources/python). */
interface StagedPython {
  pythonBin: string;
}

/**
 * python-build-standalone install_only layout under `$MOKUN_RESOURCES/python`:
 * `bin/python3` + `lib/python3.x/site-packages` on macOS/Linux,
 * `python.exe` + `Lib/site-packages` on Windows.
 */
export function bundledPythonLayout(
  resources: string,
  platform: NodeJS.Platform = process.platform
): { pythonBin: string; sitePackages: string | null } {
  const root = path.join(resources, "python");
  if (platform === "win32") {
    return {
      pythonBin: path.join(root, "python.exe"),
      sitePackages: path.join(root, "Lib", "site-packages")
    };
  }
  const libDir = path.join(root, "lib");
  const ver = existsSync(libDir)
    ? readdirSync(libDir).find((e) => /^python3\.\d+$/.test(e))
    : undefined;
  return {
    pythonBin: path.join(root, "bin", "python3"),
    sitePackages: ver === undefined ? null : path.join(libDir, ver, "site-packages")
  };
}

/**
 * Resolve the bundled CPython staged beside the runtime (see
 * {@link bundledPythonLayout}).
 *
 * MOKUN_ANALYSIS_PYTHON overrides the interpreter for dev/CI so the engine can
 * be exercised without a staged bundle.
 */
export function resolveBundledPython(): StagedPython | null {
  const override = process.env.MOKUN_ANALYSIS_PYTHON?.trim();
  if (override) {
    return existsSync(override) ? { pythonBin: override } : null;
  }

  const resources = process.env.MOKUN_RESOURCES?.trim();
  if (!resources) return null;

  const { pythonBin } = bundledPythonLayout(resources);
  return existsSync(pythonBin) ? { pythonBin } : null;
}

function bundledSitePackageExists(pkg: string): boolean {
  const resources = process.env.MOKUN_RESOURCES?.trim();
  if (!resources) return false;
  const { sitePackages } = bundledPythonLayout(resources);
  return sitePackages !== null && existsSync(path.join(sitePackages, pkg));
}

/** Site-packages presence check — used by tests to validate a staged bundle. */
export function bundledPythonHasSitePackages(): boolean {
  return bundledSitePackageExists("pandas");
}

/** Site-packages matplotlib check — plot channel activates only when bundled. */
export function bundledPythonHasMatplotlib(): boolean {
  return bundledSitePackageExists("matplotlib");
}

/**
 * Modules the submitted program may import. Guidance, not the boundary: the
 * audit hook (no network, no processes, writes only to OUT_DIR, reads only in
 * the workspace and granted folders) and the OS sandbox are. Libraries import
 * their own dependencies freely (the guard only checks the program's own
 * imports). Bundled wheels: scripts/python-packages-pin.json.
 */
export const ALLOWED_IMPORTS: ReadonlySet<string> = new Set([
  // bundled wheels
  "pandas",
  "numpy",
  "openpyxl",
  "matplotlib",
  "PIL",
  "tabulate",
  "bs4",
  "yaml",
  "rapidfuzz",
  // stdlib: compute / parse
  "json",
  "csv",
  "math",
  "cmath",
  "statistics",
  "datetime",
  "time",
  "zoneinfo",
  "calendar",
  "re",
  "itertools",
  "functools",
  "operator",
  "collections",
  "heapq",
  "bisect",
  "difflib",
  "textwrap",
  "string",
  "decimal",
  "fractions",
  "random",
  "io",
  "base64",
  "hashlib",
  "unicodedata",
  "dataclasses",
  "typing",
  "enum",
  "copy",
  "pprint",
  "uuid",
  "struct",
  "codecs",
  "warnings",
  "contextlib",
  "numbers",
  "locale",
  // stdlib: files and formats (reads in the grants, writes to OUT_DIR)
  "os",
  "pathlib",
  "glob",
  "fnmatch",
  "sqlite3",
  "zipfile",
  "gzip",
  "bz2",
  "lzma",
  "tarfile",
  "email",
  "mailbox",
  "xml",
  "html",
  "urllib"
]);

/** Reflection the import guard cannot see — fail fast before paying a spawn. */
const FORBIDDEN_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /\b__import__\s*\(/, label: "__import__()" },
  { re: /\b__builtins__\b|\b(?:eval|exec|compile)\s*\(/, label: "dynamic/reflection access" }
];

/** Extracts the root module of every import statement in a Python program. */
export function importedRootModules(code: string): string[] {
  const roots: string[] = [];
  const importLine = /(?:^|\n)\s*import\s+([^#\n]+)/g;
  const fromLine = /(?:^|\n)\s*from\s+([\w.]+)\s+import\b/g;
  for (const m of code.matchAll(importLine)) {
    for (const part of m[1]!.split(",")) {
      const name = part
        .trim()
        .split(/\s+as\s+/)[0]
        ?.trim();
      if (name) roots.push(name.split(".")[0]!);
    }
  }
  for (const m of code.matchAll(fromLine)) {
    roots.push(m[1]!.split(".")[0]!);
  }
  return roots;
}

/**
 * Static pre-check mirroring the JS engine's FORBIDDEN_PATTERNS loop: fail
 * fast with an actionable message before paying a python spawn. The runtime
 * import guard in the harness is the backstop for anything this misses.
 */
export function lintPythonAnalysisCode(code: string): string | null {
  for (const { re, label } of FORBIDDEN_PATTERNS) {
    if (re.test(code))
      return `${label} is not available in the analysis sandbox — import modules normally.`;
  }
  const roots = importedRootModules(code);
  const preloaded = [...new Set(roots.filter((root) => ANALYSIS_PRELOADED_NAMES.has(root)))];
  if (preloaded.length > 0) {
    return `${preloaded.join(", ")} ${preloaded.length === 1 ? "is" : "are"} already defined in the program — call ${preloaded.length === 1 ? "it" : "them"} directly, without an import (e.g. read_document("invoice.pdf")).`;
  }
  const disallowed = roots.filter((root) => !ALLOWED_IMPORTS.has(root));
  if (disallowed.length > 0) {
    return (
      `Analysis code cannot import ${[...new Set(disallowed)].join(", ")} — the sandbox has no pip and no network. ` +
      "Bundled: pandas, numpy, openpyxl (read), matplotlib, PIL, tabulate, bs4, yaml, rapidfuzz, plus the stdlib for " +
      "files and formats (os, pathlib, glob, sqlite3, zipfile, email, xml, html, csv, json, re, datetime, …); " +
      "documents of any type: read_document(ref)."
    );
  }
  return null;
}

export interface PythonEngineOptions {
  code: string;
  /** Pre-parsed payload from the shared loading plane. */
  dataPayload: AnalysisDataPayload;
  timeoutMs: number;
  /**
   * Staging dir (OUT_DIR) for a one-shot run: the only place the program may
   * write. A session kernel (`kernelHost`) owns its own and reports it back.
   */
  outDir?: string;
  /** Roots the program may read: the workspace and the chat's granted folders. */
  readRoots?: readonly string[];
  /** Working directory of the program — relative paths resolve like the other tools'. */
  cwd?: string;
  /** Absolute workspace root (exposed as WORKSPACE). */
  workspace?: string;
  /** Host side of `read_document(ref)`: the document plane through the read grants. */
  readDocument?: (ref: string) => Promise<unknown>;
  /** The chat session's kernel: state persists between calls. Absent → one-shot run. */
  kernelHost?: AnalysisKernelHost;
  /** Per-request resource ceilings. */
  limits?: AnalysisProcessLimits;
  /**
   * Test seam — stable library cache dir (MPLCONFIGDIR). Production default is
   * the host-owned `analysis-cache/matplotlib` under the global config dir.
   */
  cacheDir?: string;
  /** Project root for OS sandbox wrapping (read-only; OUT_DIR + cache writable, no network). */
  workspaceRoot?: string;
  /** Cancels the request (and the kernel serving it). */
  signal?: AbortSignal;
}

export type PythonEngineResult = Omit<AnalysisKernelResult, "kernel"> &
  Partial<Pick<AnalysisKernelResult, "kernel">>;

/**
 * True when the analysis sandbox can run Python (bundled runtime or override).
 * runAnalysis uses this to pick the engine.
 */
export function pythonEngineAvailable(): boolean {
  return resolveBundledPython() !== null;
}

/** Run model-authored Python. Prefer runAnalysis() — this is the engine behind it. */
export async function runPythonEngine(options: PythonEngineOptions): Promise<PythonEngineResult> {
  const staged = resolveBundledPython();
  if (!staged) {
    return {
      ok: false,
      error:
        "Bundled python runtime not found (MOKUN_RESOURCES/python missing). " +
        "Rebuild the app bundle or set MOKUN_ANALYSIS_PYTHON to a python3 binary."
    };
  }
  const cacheDir = ensureAnalysisCacheDir(options.cacheDir);
  // Preserve the shared loader's representation, including extracted documents.
  const dataPayload = options.dataPayload;
  const payload = {
    rows: dataPayload.rows,
    columns: dataPayload.columns,
    texts: dataPayload.texts,
    ...(dataPayload.tables ? { tables: dataPayload.tables } : {}),
    ...(dataPayload.dfName ? { dfName: dataPayload.dfName } : {}),
    ...(dataPayload.workbooks ? { workbooks: dataPayload.workbooks } : {}),
    ...(dataPayload.textFirst ? { textFirst: true } : {})
  };
  const config: AnalysisKernelConfig = {
    pythonBin: staged.pythonBin,
    allowlist: [...ALLOWED_IMPORTS],
    readRoots: options.readRoots ?? [],
    ...(options.cwd ? { cwd: options.cwd } : {}),
    ...(options.workspace ? { workspace: options.workspace } : {}),
    ...(cacheDir ? { cacheDir } : {}),
    ...(options.limits ? { limits: options.limits } : {}),
    ...(options.workspaceRoot ? { workspaceRoot: options.workspaceRoot } : {})
  };
  const request = {
    code: options.code,
    payload,
    timeoutMs: options.timeoutMs,
    ...(options.readDocument ? { readDocument: options.readDocument } : {}),
    ...(options.signal ? { signal: options.signal } : {})
  };
  if (options.kernelHost) return options.kernelHost.run(config, request);
  let kernel: AnalysisKernel;
  try {
    kernel = new AnalysisKernel({
      ...config,
      ...(options.outDir ? { outDir: options.outDir } : {})
    });
  } catch (error) {
    return { ok: false, error: unknownErrorMessage(error) };
  }
  try {
    return await kernel.run(request);
  } finally {
    kernel.dispose("one-shot run finished");
  }
}
