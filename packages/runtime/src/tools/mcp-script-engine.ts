/**
 * Sandbox for `run_mcp_script`: the model writes a short JavaScript program
 * that chains integration calls (`await mcp.call(name, args)`); only what it
 * returns and logs comes back to the model, not every intermediate result.
 *
 * The program runs in a separate Node process with the permission model on
 * (no filesystem, network, child processes or workers) inside a `vm` context
 * without string code generation. Its one way out is a line protocol on its
 * own stdio: `{t:"call"}` frames the host answers with `{t:"result"}`, and one
 * `{t:"done"}` frame. A program that escapes the context can still only write
 * frames — the same `mcp.call` it already had — and every call is resolved and
 * judged on the host side (`onCall`), never inside the sandbox.
 *
 * The compute budget counts only the time the program runs while no call is
 * outstanding: waiting on a server is bounded by that server's own learned
 * deadline, not by the program's budget.
 */

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { hostSpawnCwd } from "../platform/host-spawn-cwd.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** One call the program asked for. */
export interface McpScriptCall {
  name: string;
  arguments: unknown;
}

export type McpScriptCallAnswer =
  { ok: true; value: unknown } | { ok: false; error: string; code?: string };

export interface McpScriptOptions {
  code: string;
  onCall: (call: McpScriptCall) => Promise<McpScriptCallAnswer>;
  signal?: AbortSignal | undefined;
  /** Test seam — production uses `MCP_SCRIPT_COMPUTE_BUDGET_MS`; compute time the program may use between calls. */
  computeBudgetMs?: number;
  /** Test seam — production uses `MCP_SCRIPT_MAX_CALLS`. */
  maxCalls?: number;
}

export interface McpScriptCallRecord {
  name: string;
  ok: boolean;
  error?: string;
}

export interface McpScriptRun {
  ok: boolean;
  result?: unknown;
  error?: string;
  logs: string[];
  calls: McpScriptCallRecord[];
}

/**
 * Compute budget of model-authored code between calls (not an external latency): fixed, so a runaway loop cannot buy more.
 * @provenance cap
 */
export const MCP_SCRIPT_COMPUTE_BUDGET_MS = 10_000;
/**
 * Calls one program may make; each one is permission-judged and may ask the user.
 * @provenance cap
 */
export const MCP_SCRIPT_MAX_CALLS = 100;
/**
 * Log lines kept from one program.
 * @provenance cap
 */
const MAX_LOG_LINES = 50;
/**
 * Bytes the program may write on its protocol channel (call arguments and its result).
 * @provenance cap
 */
const MAX_STDOUT_BYTES = 8 * 1024 * 1024;
/**
 * Diagnostic bytes kept from the sandbox process.
 * @provenance cap
 */
const MAX_STDERR_BYTES = 64 * 1024;

const CHILD_SOURCE = `
const vm = require("node:vm");
const readline = require("node:readline");
const pending = new Map();
const logs = [];
let nextId = 0;
const send = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const show = (value) => {
  if (typeof value === "string") return value;
  try { return JSON.stringify(value); } catch { return String(value); }
};
const log = (...parts) => { if (logs.length < ${MAX_LOG_LINES}) logs.push(parts.map(show).join(" ")); };
const sandboxConsole = Object.freeze({ log, info: log, warn: log, error: log });
function call(name, args) {
  if (typeof name !== "string" || !name.trim()) {
    return Promise.reject(new TypeError("mcp.call(name, args): name must be the server/tool name"));
  }
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    send({ t: "call", id, name, args: args === undefined ? {} : args });
  });
}
const mcp = Object.freeze({ call });
async function start(code) {
  try {
    const context = vm.createContext(Object.create(null), {
      name: "mokun-mcp-script",
      codeGeneration: { strings: false, wasm: false }
    });
    const program = vm.runInContext("(async function (mcp, console) {\\n" + code + "\\n})", context);
    const result = await program(mcp, sandboxConsole);
    send({ t: "done", ok: true, result: result === undefined ? null : result, logs });
  } catch (error) {
    send({ t: "done", ok: false, error: String((error && error.message) || error), logs });
  }
}
readline.createInterface({ input: process.stdin }).on("line", (line) => {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  if (message.t === "start") { start(String(message.code)); return; }
  if (message.t !== "result") return;
  const waiter = pending.get(message.id);
  if (!waiter) return;
  pending.delete(message.id);
  if (message.ok) waiter.resolve(message.value);
  else waiter.reject(Object.assign(new Error(message.error), { code: message.code }));
});
`;

interface CallFrame {
  t: "call";
  id: number;
  name: string;
  args: unknown;
}

interface DoneFrame {
  t: "done";
  ok: boolean;
  result?: unknown;
  error?: string;
  logs?: unknown;
}

export function parseFrame(line: string): CallFrame | DoneFrame | null {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch (error) {
    // The program owns its stdout: a stray line is not a frame.
    noteSuppressedError("mcp-script-engine.parseFrame", error, "probe");
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const frame = value as Record<string, unknown>;
  if (frame.t === "call" && typeof frame.id === "number" && typeof frame.name === "string") {
    return { t: "call", id: frame.id, name: frame.name, args: frame.args };
  }
  if (frame.t === "done" && typeof frame.ok === "boolean") {
    const error = typeof frame.error === "string" ? frame.error : undefined;
    return {
      t: "done",
      ok: frame.ok,
      result: frame.result,
      logs: frame.logs,
      ...(error === undefined ? {} : { error })
    };
  }
  return null;
}

function logLines(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((line): line is string => typeof line === "string").slice(0, MAX_LOG_LINES)
    : [];
}

/** Counts only the time the program runs while no call is outstanding. */
function createComputeClock(budgetMs: number, onExhausted: () => void) {
  let left = budgetMs;
  let since = Date.now();
  let timer: NodeJS.Timeout | undefined;
  return {
    stop(): void {
      clearTimeout(timer);
    },
    pause(): void {
      clearTimeout(timer);
      left -= Date.now() - since;
    },
    resume(): void {
      since = Date.now();
      timer = setTimeout(onExhausted, Math.max(0, left));
    }
  };
}

interface ScriptCallHost {
  onCall: McpScriptOptions["onCall"];
  maxCalls: number;
  clock: ReturnType<typeof createComputeClock>;
  reply: (id: number, reply: McpScriptCallAnswer) => void;
  isSettled: () => boolean;
}

/** Runs the program's calls on the host, records them and holds the clock while any is open. */
function createCallDispatcher(host: ScriptCallHost) {
  const calls: McpScriptCallRecord[] = [];
  const inFlight = new Set<Promise<void>>();
  const handle = (frame: CallFrame): void => {
    if (calls.length >= host.maxCalls) {
      host.reply(frame.id, {
        ok: false,
        code: "call_budget",
        error: `A script may make at most ${host.maxCalls} calls.`
      });
      return;
    }
    const record: McpScriptCallRecord = { name: frame.name, ok: false };
    calls.push(record);
    if (inFlight.size === 0) host.clock.pause();
    const work = host
      .onCall({ name: frame.name, arguments: frame.args })
      .catch((error: unknown): McpScriptCallAnswer => ({ ok: false, error: String(error) }))
      .then((reply) => {
        record.ok = reply.ok;
        if (!reply.ok) record.error = reply.error;
        host.reply(frame.id, reply);
      })
      .finally(() => {
        inFlight.delete(work);
        if (inFlight.size === 0 && !host.isSettled()) host.clock.resume();
      });
    inFlight.add(work);
  };
  return { calls, inFlight, handle };
}

interface SandboxListeners {
  finish: (run: Omit<McpScriptRun, "calls">) => void;
  handleCall: (frame: CallFrame) => void;
  isSettled: () => boolean;
}

/** Turns what the sandbox process writes, or how it ends, into calls and the run's outcome. */
function listenToSandbox(
  child: ChildProcessWithoutNullStreams,
  { finish, handleCall, isSettled }: SandboxListeners
): void {
  let stdoutBytes = 0;
  let stderr = "";
  createInterface({ input: child.stdout }).on("line", (line) => {
    stdoutBytes += Buffer.byteLength(line) + 1;
    if (stdoutBytes > MAX_STDOUT_BYTES) {
      finish({ ok: false, error: "The script wrote more than the sandbox allows.", logs: [] });
      return;
    }
    const frame = parseFrame(line);
    if (!frame || isSettled()) return;
    if (frame.t === "call") {
      handleCall(frame);
      return;
    }
    finish({
      ok: frame.ok,
      ...(frame.ok ? { result: frame.result } : { error: frame.error ?? "unknown error" }),
      logs: logLines(frame.logs)
    });
  });
  // A reply to a program that already ended meets a closed pipe.
  child.stdin.on("error", (error) =>
    noteSuppressedError("mcp-script-engine.stdin", error, "best-effort")
  );
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => {
    if (stderr.length < MAX_STDERR_BYTES) stderr += chunk;
  });
  child.on("error", (error) =>
    finish({ ok: false, error: `The script sandbox failed: ${error.message}`, logs: [] })
  );
  child.on("close", (code) =>
    finish({
      ok: false,
      error: `The script sandbox exited (code ${code}): ${stderr.trim() || "no diagnostics"}`,
      logs: []
    })
  );
}

/** Run one program to its end, its budget, or the call's cancellation. */
export function runMcpScript(options: McpScriptOptions): Promise<McpScriptRun> {
  const computeBudgetMs = options.computeBudgetMs ?? MCP_SCRIPT_COMPUTE_BUDGET_MS;
  const maxCalls = options.maxCalls ?? MCP_SCRIPT_MAX_CALLS;
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ["--permission", "--max-old-space-size=256", "-e", CHILD_SOURCE],
      { cwd: hostSpawnCwd(), env: {} }
    );
    let settled = false;

    const finish = (run: Omit<McpScriptRun, "calls">): void => {
      if (settled) return;
      settled = true;
      clock.stop();
      options.signal?.removeEventListener("abort", onAbort);
      child.kill("SIGKILL");
      // A call already admitted runs to its end; its record belongs to this run.
      void Promise.allSettled([...dispatcher.inFlight]).then(() =>
        resolve({ ...run, calls: dispatcher.calls })
      );
    };
    const clock = createComputeClock(computeBudgetMs, () =>
      finish({
        ok: false,
        error: `The script used its ${computeBudgetMs / 1000}s compute budget. Do less work between calls.`,
        logs: []
      })
    );
    const dispatcher = createCallDispatcher({
      onCall: options.onCall,
      maxCalls,
      clock,
      reply: (id, reply) => {
        if (settled) return;
        child.stdin.write(`${JSON.stringify({ t: "result", id, ...reply })}\n`);
      },
      isSettled: () => settled
    });
    const onAbort = (): void => finish({ ok: false, error: "The script was cancelled.", logs: [] });
    if (options.signal?.aborted) {
      onAbort();
      return;
    }
    options.signal?.addEventListener("abort", onAbort, { once: true });

    listenToSandbox(child, { finish, handleCall: dispatcher.handle, isSettled: () => settled });

    clock.resume();
    child.stdin.write(`${JSON.stringify({ t: "start", code: options.code })}\n`);
  });
}
