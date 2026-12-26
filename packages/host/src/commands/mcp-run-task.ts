// `mokun_run_task`: one headless run through `mokun exec` (the GUI's
// composition root) in a child process of this very CLI — its own stdout
// (the MCP server's stdout is the JSON-RPC channel), its own process group
// (a deadline stops the whole tree), the exec's honest outcome. Nobody
// answers asks there: `mokun exec` refuses them (never `--dangerously-skip-sandbox`).
import { spawn } from "node:child_process";
import path from "node:path";

import type { MokunRunTaskInput, MokunRunTaskResult } from "@mokun/runtime";
import {
  killProcessGroup,
  noteSuppressedError,
  signalProcessGroup,
  trackProcessGroup
} from "@mokun/runtime";

const MAX_STDOUT_BYTES = 4 * 1024 * 1024; // @provenance cap
const KILL_GRACE_MS = 3_000; // @provenance design: time the process group gets between SIGTERM and SIGKILL

/**
 * The env the macOS app hands its runtime, derived when this CLI runs from the
 * app bundle (`…/Resources/Resources/runtime/host-dist/bin.js`) and the caller
 * did not set it: bundled Python, tools and models resolve as in the app.
 */
export function bundleExecEnv(
  entry: string,
  env: NodeJS.ProcessEnv = process.env
): NodeJS.ProcessEnv {
  const next: NodeJS.ProcessEnv = { ...env };
  const hostDist = path.dirname(entry);
  const runtimeDir = path.dirname(hostDist);
  if (path.basename(hostDist) !== "host-dist" || path.basename(runtimeDir) !== "runtime")
    return next;
  const resources = path.dirname(runtimeDir);
  if (!next.MOKUN_RESOURCES) next.MOKUN_RESOURCES = resources;
  if (!next.MOKUN_BUNDLE_ROOT) next.MOKUN_BUNDLE_ROOT = runtimeDir;
  if (!next.MOKUN_FORCE_FILE_BACKED_SHELL) next.MOKUN_FORCE_FILE_BACKED_SHELL = "1";
  return next;
}

/** The exec's `{"type":"result",…}` line (json output format), if it printed one. */
export function parseExecResult(stdout: string): Record<string, unknown> | null {
  const lines = stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const parsed: unknown = JSON.parse(lines[i]!);
      if (
        parsed &&
        typeof parsed === "object" &&
        (parsed as { type?: unknown }).type === "result"
      ) {
        return parsed as Record<string, unknown>;
      }
    } catch (error) {
      noteSuppressedError("mcp-run-task.parseExecResult", error, "probe");
      continue; // Not a protocol line.
    }
  }
  return null;
}

export function execArgs(entry: string, input: MokunRunTaskInput): string[] {
  return [
    entry,
    "exec",
    "--workspace",
    input.workspace,
    "--output-format",
    "json",
    "--permission-mode",
    input.permissionMode,
    "--prompt",
    input.prompt
  ];
}

/** One run at a time per server: local models serve one request slot. */
export function createExecTaskRunner(
  entry: string = process.argv[1] ?? "",
  nodeBinary: string = process.execPath
): (input: MokunRunTaskInput) => Promise<MokunRunTaskResult> {
  let running = false;
  return async (input) => {
    if (running) {
      throw new Error("A mokun_run_task is already running in this server; wait for it to finish.");
    }
    running = true;
    try {
      return await runExecChild(nodeBinary, entry, input);
    } finally {
      running = false;
    }
  };
}

const STOP_SIGNALS = ["SIGTERM", "SIGINT"] as const;

/**
 * Stops the child's tree when the request is aborted, this process is told to
 * stop or it exits. Returns the release for after the child closed: it removes
 * the listeners and then lets a received signal end this process.
 */
function stopWithCaller(
  pid: number | undefined,
  abort: AbortSignal | undefined,
  stop: () => void
): () => void {
  const untrack = trackProcessGroup(pid);
  let received: NodeJS.Signals | undefined;
  const onSignal = (name: NodeJS.Signals): void => {
    // Asked twice: no more waiting.
    if (received && pid) signalProcessGroup(pid, "SIGKILL");
    else stop();
    received = name;
  };
  for (const name of STOP_SIGNALS) process.on(name, onSignal);
  abort?.addEventListener("abort", stop, { once: true });
  return () => {
    untrack();
    abort?.removeEventListener("abort", stop);
    for (const name of STOP_SIGNALS) process.removeListener(name, onSignal);
    if (received) process.kill(process.pid, received);
  };
}

function runExecChild(
  nodeBinary: string,
  entry: string,
  input: MokunRunTaskInput
): Promise<MokunRunTaskResult> {
  return new Promise((resolve, reject) => {
    if (input.signal?.aborted) {
      reject(new Error("mokun_run_task was cancelled before it started."));
      return;
    }
    const child = spawn(nodeBinary, execArgs(entry, input), {
      cwd: input.workspace,
      env: bundleExecEnv(entry),
      stdio: ["ignore", "pipe", "ignore"],
      detached: true
    });
    let stdout = "";
    let timedOut = false;
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      if (stdout.length < MAX_STDOUT_BYTES) stdout += chunk;
    });
    const stopTree = () => killProcessGroup(child.pid, KILL_GRACE_MS);
    const deadline = setTimeout(() => {
      timedOut = true;
      stopTree();
    }, input.timeoutMs);
    const release = stopWithCaller(child.pid, input.signal, stopTree);
    child.on("error", (error) => {
      clearTimeout(deadline);
      release();
      reject(new Error(`mokun exec could not start: ${error.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(deadline);
      release();
      const result = parseExecResult(stdout);
      const denials = result?.permission_denials;
      resolve({
        outcome: timedOut
          ? "timed_out"
          : typeof result?.outcome === "string"
            ? result.outcome
            : "failed",
        exitCode: code,
        ...(typeof result?.session_id === "string" ? { sessionId: result.session_id } : {}),
        result: typeof result?.result === "string" ? result.result : "",
        timedOut,
        ...(Array.isArray(denials) ? { permissionDenials: denials.map(String) } : {})
      });
    });
  });
}
