/**
 * The analysis kernel: one sandboxed Python process that serves run_analysis
 * requests one stdin line at a time and keeps its state between them —
 * variables, and every input loaded so far (`dfs` / `texts` merge).
 *
 * Small models work like in a notebook: load, look, then compute. A fresh
 * process per call broke exactly that (session 2: inputs loaded in one call,
 * `texts` empty in the next; a text file written in one call, gone in the
 * next). `AnalysisKernelHost` holds one kernel per chat session (on the
 * session's scope — never a module singleton) and restarts it when it must:
 * idle, timeout, a limit, cancel, or new read roots (the OS profile is fixed at
 * spawn). A restart is reported in the result; files in the workspace stay.
 *
 * A one-shot run (no host) is the same kernel, started and disposed around one
 * request — one code path.
 */

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { unsandboxedCodeAllowed } from "../../permissions/unsandboxed-code-approval.js";
import {
  inboxChannel,
  sandboxPassesNoStdin,
  stdinChannel,
  type HostChannel
} from "./run-analysis-host-channel.js";
import { ensureAnalysisKernelRoot } from "./run-analysis-python-cache.js";
import { SANDBOX_HARNESS } from "./run-analysis-python-harness.js";

/**
 * Where the harness file sits in the kernel's out dir: a folder, which plot and data
 * collection skip (they deliver only the files directly in the out dir).
 */
/**
 * How long a kernel asked to exit gets before it is stopped: the harness ends at
 * once, its sandbox then removes the command's access entries.
 * @provenance design
 */
const KERNEL_EXIT_GRACE_MS = 10_000;

/** Kernels asked to exit whose process has not closed yet. */
const exiting = new Set<Promise<void>>();

/** Settles once every kernel asked to exit has closed (or been killed after its grace). */
export async function analysisKernelsExited(): Promise<void> {
  await Promise.all([...exiting]);
}

const ANALYSIS_HARNESS_FOLDER = ".analysis-harness";
import { isInUserDataArea, resolveShellSpawnPlan } from "../shell-sandbox/index.js";
import { watchProcessTreeMemory } from "../shell-sandbox/process-tree-memory.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";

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

export interface AnalysisKernelRequest {
  code: string;
  payload: Record<string, unknown>;
  timeoutMs: number;
  readDocument?: (ref: string) => Promise<unknown>;
  signal?: AbortSignal;
}

export interface AnalysisKernelState {
  calls: number;
  texts: string[];
  frames: string[];
  variables: string[];
}

export interface AnalysisKernelResult {
  ok: boolean;
  result?: unknown;
  logs?: string[];
  error?: string;
  /** Staging dir the program wrote into (finalized by the caller). */
  outDir?: string;
  /** What the kernel holds after this request. */
  state?: AnalysisKernelState;
  kernel: "new" | "reused";
  /** Set when a kernel that had served requests was replaced before this one. */
  restarted?: string;
}

const MAX_STDOUT_BYTES = 64 * 1024 * 1024; // @provenance cap
const MAX_STDERR_BYTES = 256 * 1024; // @provenance cap
const MAX_LOG_LINES = 50; // @provenance cap
/** A line the harness writes to ask the host (read_document); never the result envelope. */
const RPC_PREFIX = "\x1eMOKUN-RPC ";

type Waiter = {
  request: AnalysisKernelRequest;
  resolve: (result: Omit<AnalysisKernelResult, "kernel">) => void;
  stdoutBytes: number;
  timer: ReturnType<typeof setTimeout>;
  /** Detached when the request settles: the kernel outlives its requests. */
  detachAbort: () => void;
};

/** The interpreter's prefix as a read root, when it sits in a confined user-data area (a venv under the home). */
function interpreterReadRoot(pythonBin: string): string[] {
  const prefix = path.dirname(path.dirname(pythonBin));
  return isInUserDataArea(prefix) ? [prefix] : [];
}

export class AnalysisKernel {
  readonly outDir: string;
  readonly readRoots: ReadonlySet<string>;
  readonly cwd: string | undefined;
  /** Requests answered so far. */
  calls = 0;
  /** Why the process is gone, once it is. */
  deathReason: string | undefined;
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly toHarness: HostChannel;
  private readonly ownsOutDir: boolean;
  private readonly limits: AnalysisProcessLimits;
  private readonly stopMemoryWatch: () => void;
  private pending = "";
  private stderr = "";
  private waiter: Waiter | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(config: AnalysisKernelConfig) {
    this.limits = config.limits ?? DEFAULT_ANALYSIS_LIMITS;
    this.ownsOutDir = config.outDir === undefined;
    const kernelRoot = config.outDir === undefined ? ensureAnalysisKernelRoot() : null;
    this.outDir =
      config.outDir ??
      mkdtempSync(
        path.join(kernelRoot ?? os.tmpdir(), kernelRoot ? "out-" : "mokun-analysis-out-")
      );
    this.readRoots = new Set(config.readRoots);
    this.cwd = config.cwd;
    const env: NodeJS.ProcessEnv = {
      ...(process.env.PATH ? { PATH: process.env.PATH } : {}),
      ...(process.env.LANG ? { LANG: process.env.LANG } : {}),
      ...(process.env.LC_ALL ? { LC_ALL: process.env.LC_ALL } : {}),
      ...(process.env.TMPDIR ? { TMPDIR: process.env.TMPDIR } : {}),
      MOKUN_PY_ALLOWLIST: JSON.stringify([...config.allowlist]),
      MOKUN_PY_OUT_DIR: this.outDir,
      ...(config.workspace ? { MOKUN_PY_WORKSPACE: config.workspace } : {}),
      MOKUN_PY_READ_ROOTS: JSON.stringify([...config.readRoots]),
      MOKUN_PY_LIMITS: JSON.stringify({
        cpuSeconds: this.limits.cpuSeconds,
        fileBytes: this.limits.fileBytes,
        openFiles: this.limits.openFiles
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
    const harnessDir = path.join(this.outDir, ANALYSIS_HARNESS_FOLDER);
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
      extraWritablePaths: [
        kernelRoot ?? this.outDir,
        ...(config.cacheDir ? [config.cacheDir] : [])
      ],
      readRoots: [...config.readRoots, ...interpreterReadRoot(config.pythonBin)],
      config: { fullNetwork: false, localServers: false, filesystem: "read-only" }
    });
    const binary = plan.argv[0];
    if (!binary) throw new Error("Analysis sandbox spawn plan missing executable.");
    if (!plan.sandboxed && !unsandboxedCodeAllowed()) {
      if (this.ownsOutDir) rmSync(this.outDir, { recursive: true, force: true });
      throw new Error(
        "No OS sandbox is active and the user has not approved running analysis code without one."
      );
    }
    // Never the runtime's own cwd: under read confinement it may be unreadable
    // (a checkout under /Users), and relative paths must not land there anyway.
    this.child = spawn(binary, plan.argv.slice(1), {
      env: plan.env,
      cwd: config.cwd ?? this.outDir
    });
    this.stopMemoryWatch = watchProcessTreeMemory(this.child.pid, this.limits.memoryBytes, (rss) =>
      this.kill(
        `memory limit: used ${Math.round(rss / 1024 ** 2)} MB, over ${Math.round(this.limits.memoryBytes / 1024 ** 3)} GB — process the files in chunks (usecols, chunksize) or aggregate earlier`
      )
    );
    this.toHarness = inbox ? inboxChannel(inbox) : stdinChannel(this.child.stdin);
    this.child.stdout.on("data", (chunk: Buffer) => this.onStdout(chunk));
    this.child.stderr.on("data", (chunk: Buffer) => {
      this.stderr += chunk.toString("utf8");
      if (this.stderr.length > MAX_STDERR_BYTES)
        this.stderr = this.stderr.slice(-MAX_STDERR_BYTES / 2);
    });
    this.child.on("error", (error) => this.kill(`python failed: ${error.message}`));
    this.child.on("close", (_code, signal) => {
      const reason =
        this.deathReason ??
        (signal === "SIGXCPU"
          ? `CPU limit (${this.limits.cpuSeconds}s per request) — simplify the computation or sample the data`
          : (this.stderr.trim().split("\n").at(-1) ?? "") || "the sandbox exited");
      this.deathReason = reason;
      this.settle({ ok: false, error: `Analysis stopped: ${reason}.` });
      this.stopMemoryWatch();
    });
    this.child.stdin.on("error", () => this.kill("the sandbox closed its input"));
  }

  get alive(): boolean {
    return this.deathReason === undefined;
  }

  /** Serve one request; requests queue behind each other. */
  run(request: AnalysisKernelRequest): Promise<Omit<AnalysisKernelResult, "kernel">> {
    const next = this.queue.then(() => this.runNow(request));
    this.queue = next.catch((error: unknown) => {
      noteSuppressedError("run-analysis-kernel.run", error, "probe");
      return undefined;
    });
    return next;
  }

  /**
   * An idle kernel is asked to exit and stopped only if it does not within
   * the grace: a sandbox stopped from outside cannot undo what it set up for
   * the command (srt-win leaves its per-command denies until a later srt-win
   * call walks them away). A busy kernel is stopped at once.
   */
  dispose(reason = "disposed"): void {
    const removeOutDir = () => {
      if (this.ownsOutDir) rmSync(this.outDir, { recursive: true, force: true });
    };
    if (!this.alive || this.waiter) {
      this.kill(reason);
      removeOutDir();
      return;
    }
    this.deathReason = reason;
    this.stopMemoryWatch?.();
    const fallback = setTimeout(() => this.child.kill("SIGKILL"), KERNEL_EXIT_GRACE_MS);
    fallback.unref?.();
    const exited = new Promise<void>((resolve) =>
      this.child.once("close", () => {
        clearTimeout(fallback);
        removeOutDir();
        exiting.delete(exited);
        resolve();
      })
    );
    exiting.add(exited);
    this.toHarness.close();
  }

  private runNow(request: AnalysisKernelRequest): Promise<Omit<AnalysisKernelResult, "kernel">> {
    if (!this.alive)
      return Promise.resolve({ ok: false, error: `Analysis stopped: ${this.deathReason}.` });
    return new Promise((resolve) => {
      const timer = setTimeout(
        () =>
          this.kill(
            `timed out after ${Math.round(request.timeoutMs / 1000)}s — simplify the computation or sample the data`
          ),
        request.timeoutMs
      );
      const onAbort = () => this.kill("cancelled");
      const detachAbort = () => request.signal?.removeEventListener("abort", onAbort);
      this.waiter = { request, resolve, stdoutBytes: 0, timer, detachAbort };
      if (request.signal?.aborted) {
        this.kill("cancelled");
        return;
      }
      request.signal?.addEventListener("abort", onAbort, { once: true });
      this.toHarness.send(
        JSON.stringify({ ...request.payload, code: request.code, outDir: this.outDir })
      );
    });
  }

  private onStdout(chunk: Buffer): void {
    if (this.waiter) {
      this.waiter.stdoutBytes += chunk.length;
      if (this.waiter.stdoutBytes > MAX_STDOUT_BYTES) {
        this.kill(
          "flooded stdout (64 MB) — print less per row, or write results to OUT_DIR / output_file instead of returning them"
        );
        return;
      }
    }
    this.pending += chunk.toString("utf8");
    let newline = this.pending.indexOf("\n");
    while (newline >= 0) {
      const line = this.pending.slice(0, newline);
      this.pending = this.pending.slice(newline + 1);
      if (line.startsWith(RPC_PREFIX)) void this.answerRpc(line);
      else if (line.trim()) this.onEnvelope(line);
      newline = this.pending.indexOf("\n");
    }
  }

  private onEnvelope(line: string): void {
    let parsed: {
      ok: boolean;
      result?: unknown;
      logs?: string[];
      error?: string;
      state?: AnalysisKernelState;
    };
    try {
      parsed = JSON.parse(line) as typeof parsed;
    } catch {
      this.settle({
        ok: false,
        error: "Analysis envelope was not valid JSON — result too large or interleaved output."
      });
      return;
    }
    this.calls += 1;
    this.settle({
      ok: parsed.ok,
      ...(parsed.ok ? { result: parsed.result } : {}),
      ...(!parsed.ok && parsed.error ? { error: parsed.error } : {}),
      logs: (parsed.logs ?? []).slice(-MAX_LOG_LINES),
      ...(parsed.state ? { state: parsed.state } : {}),
      outDir: this.outDir
    });
  }

  private async answerRpc(line: string): Promise<void> {
    const readDocument = this.waiter?.request.readDocument;
    let reply: { ok: boolean; value?: unknown; error?: string };
    try {
      const request = JSON.parse(line.slice(RPC_PREFIX.length)) as {
        method?: string;
        params?: { ref?: string };
      };
      reply =
        request.method === "read_document" && readDocument
          ? { ok: true, value: await readDocument(String(request.params?.ref ?? "")) }
          : { ok: false, error: `${request.method ?? "request"} is not available in this sandbox` };
    } catch (error) {
      reply = { ok: false, error: unknownErrorMessage(error) };
    }
    if (this.alive) this.toHarness.send(JSON.stringify(reply));
  }

  private settle(result: Omit<AnalysisKernelResult, "kernel">): void {
    const waiter = this.waiter;
    if (!waiter) return;
    this.waiter = null;
    clearTimeout(waiter.timer);
    waiter.detachAbort();
    waiter.resolve(result);
  }

  private kill(reason: string): void {
    if (this.deathReason === undefined) this.deathReason = reason;
    this.stopMemoryWatch?.();
    this.child?.kill("SIGKILL");
    this.settle({
      ok: false,
      error: `Analysis stopped: ${this.deathReason}. The sandbox restarts on the next call — variables and loaded inputs are gone, saved files stay.`
    });
  }
}

/** Idle kernels release their memory after this long. */
export const ANALYSIS_KERNEL_IDLE_MS = 15 * 60 * 1000; // @provenance design

/**
 * One chat session's analysis kernel. Reused while it is alive and its read
 * roots cover the request; replaced otherwise (the union of roots carries over,
 * so an approved folder does not flap the kernel). Disposed with the session.
 */
export class AnalysisKernelHost {
  private kernel: AnalysisKernel | undefined;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly idleMs = ANALYSIS_KERNEL_IDLE_MS) {}

  /** The live kernel holds loaded inputs (texts or frames) a call may use without re-loading. */
  holdsInputs(): boolean {
    return (
      this.kernel?.alive === true &&
      this.lastState !== undefined &&
      (this.lastState.texts.length > 0 || this.lastState.frames.length > 0)
    );
  }

  private lastState: AnalysisKernelState | undefined;

  async run(
    config: AnalysisKernelConfig,
    request: AnalysisKernelRequest
  ): Promise<AnalysisKernelResult> {
    const previous = this.kernel;
    const covers =
      previous?.alive === true &&
      previous.cwd === config.cwd &&
      config.readRoots.every((root) => previous.readRoots.has(root));
    let kernel: AnalysisKernel;
    let restarted: string | undefined;
    if (covers) {
      kernel = previous!;
    } else {
      if (previous && previous.calls > 0) {
        restarted = previous.alive ? "new read roots" : (previous.deathReason ?? "stopped");
      }
      const roots =
        previous && previous.cwd === config.cwd
          ? [...new Set([...previous.readRoots, ...config.readRoots])]
          : [...config.readRoots];
      previous?.dispose("replaced");
      this.lastState = undefined;
      // A session kernel owns its staging dir (fixed in the OS profile at spawn).
      const { outDir: _unused, ...owned } = config;
      void _unused;
      kernel = new AnalysisKernel({ ...owned, readRoots: roots });
      this.kernel = kernel;
    }
    this.clearIdle();
    const result = await kernel.run(request);
    if (result.state) this.lastState = result.state;
    this.armIdle();
    return { ...result, kernel: covers ? "reused" : "new", ...(restarted ? { restarted } : {}) };
  }

  dispose(): void {
    this.clearIdle();
    this.kernel?.dispose("session closed");
    this.kernel = undefined;
    this.lastState = undefined;
  }

  private armIdle(): void {
    this.idleTimer = setTimeout(() => {
      this.kernel?.dispose(`idle for ${Math.round(this.idleMs / 60_000)} minutes`);
    }, this.idleMs);
    this.idleTimer.unref?.();
  }

  private clearIdle(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
  }
}
