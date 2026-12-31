/**
 * What a kernel process is started with: its limits, environment, harness file
 * and the OS sandbox plan.
 */

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { unsandboxedCodeAllowed } from "../approval/unsandboxed-code-approval.js";
import { isInUserDataArea, resolveShellSpawnPlan } from "../../sandbox/index.js";
import { sandboxPassesNoStdin } from "./run-analysis-host-channel.js";
import { SANDBOX_HARNESS } from "./run-analysis-python-harness.js";

/**
 * Where the harness file sits in the kernel's out dir: a folder, which plot and data
 * collection skip (they deliver only the files directly in the out dir).
 */
const ANALYSIS_HARNESS_FOLDER = ".analysis-harness";

export interface AnalysisProcessLimits {
  cpuSeconds: number;
  memoryBytes: number;
  fileBytes: number;
  openFiles: number;
}

/**
 * Defaults sized for a laptop doing real work: minutes of CPU per request, a
 * few GB of frames, files the size of a large export — and no further.
 */
export const DEFAULT_ANALYSIS_LIMITS: AnalysisProcessLimits = {
  cpuSeconds: 600,
  memoryBytes: 4 * 1024 * 1024 * 1024,
  fileBytes: 512 * 1024 * 1024,
  openFiles: 512
};

export interface AnalysisKernelConfig {
  pythonBin: string;
  allowlist: readonly string[];
  /** Read roots of the user-data areas (audit hook + OS profile). */
  readRoots: readonly string[];
  cwd?: string;
  workspace?: string;
  /** Staging dir for writes; a host-owned kernel makes its own. */
  outDir?: string;
  cacheDir?: string;
  limits?: AnalysisProcessLimits;
  /** Root of the OS sandbox profile (read-only; outDir + cache writable). */
  workspaceRoot?: string;
}

/** The interpreter's prefix as a read root, when it sits in a confined user-data area (a venv under the home). */
function interpreterReadRoot(pythonBin: string): string[] {
  const prefix = path.dirname(path.dirname(pythonBin));
  return isInUserDataArea(prefix) ? [prefix] : [];
}

/** Start the sandboxed interpreter; `inbox` is set where its sandbox passes no stdin. */
export function spawnKernelProcess(
  config: AnalysisKernelConfig,
  kernel: {
    limits: AnalysisProcessLimits;
    outDir: string;
    kernelRoot: string | null;
    ownsOutDir: boolean;
  }
): { child: ChildProcessWithoutNullStreams; inbox: string | undefined } {
  const { limits, outDir, kernelRoot, ownsOutDir } = kernel;
  const env: NodeJS.ProcessEnv = {
    ...(process.env.PATH ? { PATH: process.env.PATH } : {}),
    ...(process.env.LANG ? { LANG: process.env.LANG } : {}),
    ...(process.env.LC_ALL ? { LC_ALL: process.env.LC_ALL } : {}),
    ...(process.env.TMPDIR ? { TMPDIR: process.env.TMPDIR } : {}),
    MOKUN_PY_ALLOWLIST: JSON.stringify([...config.allowlist]),
    MOKUN_PY_OUT_DIR: outDir,
    ...(config.workspace ? { MOKUN_PY_WORKSPACE: config.workspace } : {}),
    MOKUN_PY_READ_ROOTS: JSON.stringify([...config.readRoots]),
    MOKUN_PY_LIMITS: JSON.stringify({
      cpuSeconds: limits.cpuSeconds,
      fileBytes: limits.fileBytes,
      openFiles: limits.openFiles
    }),
    // matplotlib's font cache lives in the stable host-owned cache dir so the
    // font scan is paid once, not per kernel.
    ...(config.cacheDir ? { MPLCONFIGDIR: config.cacheDir } : {})
  };
  // Read-only OS sandbox: writes below the interpreter (sqlite, C extensions)
  // reach only OUT_DIR and the cache; user-data areas outside the read roots
  // are unreadable even for C-level opens.
  // The harness runs from a file: inline (`-c`) it alone exceeds the 32 767-character
  // CreateProcess limit of a Windows command line. It is written fresh before every start,
  // so code that ran in an earlier kernel of this dir cannot have changed it.
  const harnessDir = path.join(outDir, ANALYSIS_HARNESS_FOLDER);
  mkdirSync(harnessDir, { recursive: true });
  const harnessFile = path.join(harnessDir, "harness.py");
  writeFileSync(harnessFile, SANDBOX_HARNESS);
  const inbox = sandboxPassesNoStdin() ? path.join(harnessDir, "inbox") : undefined;
  if (inbox) env.MOKUN_PY_INBOX = inbox;
  const plan = resolveShellSpawnPlan({
    command: "",
    workspaceRoot: config.workspaceRoot ?? os.tmpdir(),
    env,
    wrapCommand: (cmd) => cmd,
    transport: "pipe",
    directArgv: [config.pythonBin, "-I", "-B", harnessFile],
    extraWritablePaths: [kernelRoot ?? outDir, ...(config.cacheDir ? [config.cacheDir] : [])],
    readRoots: [...config.readRoots, ...interpreterReadRoot(config.pythonBin)],
    withoutDownloads: true,
    config: { fullNetwork: false, localServers: false, filesystem: "read-only" }
  });
  const binary = plan.argv[0];
  if (!binary) throw new Error("Analysis sandbox spawn plan missing executable.");
  if (!plan.sandboxed && !unsandboxedCodeAllowed()) {
    if (ownsOutDir) rmSync(outDir, { recursive: true, force: true });
    throw new Error(
      "No OS sandbox is active and the user has not approved running analysis code without one."
    );
  }
  // Never the runtime's own cwd: under read confinement it may be unreadable
  // (a checkout under /Users), and relative paths must not land there anyway.
  const child = spawn(binary, plan.argv.slice(1), {
    env: plan.env,
    cwd: config.cwd ?? outDir
  });
  return { child, inbox };
}
