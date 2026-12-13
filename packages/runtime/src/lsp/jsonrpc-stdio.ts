import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import os from "node:os";
import { buildUserToolEnv } from "../platform/user-tool-env.js";
import {
  describeCut,
  opClass,
  recordDuration,
  resolveDeadline,
  type DeadlineBounds,
  type OpClass
} from "../utils/learned-deadline.js";
import {
  getShellSandboxRuntimeConfig,
  resolveShellSpawnPlan
} from "../tools/shell-sandbox/index.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";

/**
 * Deadline of an LSP request until its method and server have enough latency samples.
 * @provenance prior
 */
export const LSP_REQUEST_PRIOR_MS = 4_000;
/**
 * Safety cap: what a hung server may cost one tool call, however often it timed out before.
 * @provenance cap
 */
const LSP_DEADLINE_CEILING_MS = 15_000;

export function lspRequestClass(method: string, serverId: string): OpClass {
  return opClass("lsp", method, serverId);
}

export class LspRequestTimeoutError extends Error {
  constructor(
    readonly method: string,
    readonly deadlineMs: number,
    cut?: string
  ) {
    super(`LSP request timed out: ${method}${cut ? ` (${cut})` : ""}`);
  }
}

type JsonRpcMessage = {
  jsonrpc?: string;
  id?: number | string | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
};

type PendingRequest = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

/** A language server never starts outside an OS sandbox unless the user turned the sandbox off; the message reaches the model. */
export class LspSandboxUnavailableError extends Error {
  constructor(reason?: string) {
    super(
      `language server not started: no OS sandbox${reason ? ` (${reason})` : ""}. Language servers run project code, so they only start inside the shell sandbox.`
    );
    this.name = "LspSandboxUnavailableError";
  }
}

export interface JsonRpcSpawnOptions {
  command: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  /**
   * The workspace the server is contained to. Language servers execute project
   * code (tsserver plugins, build scripts, proc macros), so every spawn takes
   * the shell sandbox plan and a plan without an OS sandbox is refused.
   */
  sandboxWorkspace: string;
  /** Read-only host paths the server needs (its install dir, toolchain). */
  extraReadOnlyPaths?: string[];
}

/** Answers a server→client request; the return value is the JSON-RPC result. */
export type RequestHandler = (params: unknown) => unknown;

/**
 * JSON-RPC 2.0 error code for an unknown method.
 * @provenance external
 */
const METHOD_NOT_FOUND = -32601;
/**
 * JSON-RPC 2.0 error code for an internal error.
 * @provenance external
 */
const INTERNAL_ERROR = -32603;
/**
 * Last stderr bytes kept for error messages; the pipe itself is always drained.
 * @provenance cap
 */
const STDERR_TAIL_CHARS = 4_096;
/**
 * Characters of the stderr tail quoted in an error message.
 * @provenance cap
 */
const STDERR_IN_ERROR_CHARS = 500;
/**
 * Grace between SIGTERM and SIGKILL for a server that ignores the exit request.
 * @provenance design
 */
const KILL_GRACE_MS = 2_000;

export class JsonRpcStdioTransport {
  private proc: ChildProcessWithoutNullStreams | null = null;
  /** Received bytes not yet parsed; joined once a whole frame has arrived. */
  private chunks: Buffer[] = [];
  private buffered = 0;
  /** Bytes the frame being received needs in total; 0 while its header is incomplete. */
  private frameBytesNeeded = 0;
  private nextId = 1;
  private pending = new Map<number, PendingRequest>();
  private notificationHandlers = new Map<string, (params: unknown) => void>();
  private requestHandlers = new Map<string, RequestHandler>();
  private closed = false;
  private stderrTail = "";
  /** Why the child is gone, for requests that arrive after it died. */
  private deathReason: string | null = null;

  /** True once the child is gone (exited, failed to start, or shut down). */
  get isClosed(): boolean {
    return this.closed;
  }

  /**
   * With a `serverId`, request deadlines are learned per method and server;
   * without one every request uses its caller's timeout as given.
   */
  constructor(private readonly serverId?: string) {}

  onNotification(method: string, handler: (params: unknown) => void): void {
    this.notificationHandlers.set(method, handler);
  }

  /** Methods without a handler are answered with `MethodNotFound`, never left hanging. */
  onRequest(method: string, handler: RequestHandler): void {
    this.requestHandlers.set(method, handler);
  }

  spawn(options: JsonRpcSpawnOptions): void {
    if (this.proc && !this.closed) return;
    this.closed = false;
    this.deathReason = null;
    this.chunks = [];
    this.buffered = 0;
    this.frameBytesNeeded = 0;
    this.stderrTail = "";
    const systemTmpDir = os.tmpdir();
    // Language servers can execute project code (build scripts, proc macros,
    // tsserver plugins) with no consent prompt, so they get the same child
    // environment as shell tools: the login-shell toolchain PATH, never the
    // runtime's IPC tokens or provider credentials.
    const env = {
      ...buildUserToolEnv(),
      TMPDIR: systemTmpDir,
      TEMP: systemTmpDir,
      TMP: systemTmpDir,
      ...(options.env ?? {})
    };
    const argv = [options.command, ...(options.args ?? [])];
    const plan = resolveShellSpawnPlan({
      command: argv.join(" "),
      workspaceRoot: options.sandboxWorkspace,
      env,
      wrapCommand: (command) => command,
      transport: "pipe",
      directArgv: argv,
      ...(options.extraReadOnlyPaths ? { extraReadOnlyPaths: options.extraReadOnlyPaths } : {})
    });
    // Sandbox mode "off" is the user's own opt-out, as for the unattended auto-runs.
    if (!plan.sandboxed && getShellSandboxRuntimeConfig().mode !== "off") {
      throw new LspSandboxUnavailableError(plan.passthroughReason);
    }
    const proc = spawn(plan.argv[0] ?? options.command, plan.argv.slice(1), {
      cwd: options.cwd ?? process.cwd(),
      env: plan.env,
      stdio: ["pipe", "pipe", "pipe"]
    });
    this.proc = proc;

    proc.stdout.on("data", (chunk: Buffer) => {
      this.chunks.push(chunk);
      this.buffered += chunk.length;
      if (this.buffered >= this.frameBytesNeeded) this.drainBuffer();
    });
    // An undrained stderr pipe fills (~64 KB) and blocks the server on its next log line.
    proc.stderr.on("data", (chunk: Buffer) => {
      this.stderrTail = (this.stderrTail + chunk.toString("utf8")).slice(-STDERR_TAIL_CHARS);
    });
    proc.stdin.on("error", (error) => noteSuppressedError("jsonrpc-stdio.stdin", error, "probe"));
    // ENOENT / EACCES arrive here; the cause is what the model can act on.
    proc.on("error", (error) =>
      this.markDead(proc, `LSP process error: ${unknownErrorMessage(error)}`)
    );
    proc.on("close", () => this.markDead(proc, "LSP process closed"));
  }

  notify(method: string, params?: unknown): void {
    if (!this.proc?.stdin.writable || this.closed) return;
    this.writeMessage({ jsonrpc: "2.0", method, params });
  }

  /** `priorMs` is the deadline until enough latency samples exist for this method and server. */
  async request(
    method: string,
    params?: unknown,
    priorMs = LSP_REQUEST_PRIOR_MS
  ): Promise<unknown> {
    if (this.serverId === undefined) return await this.send(method, params, priorMs);
    const key = lspRequestClass(method, this.serverId);
    const bounds: DeadlineBounds = {
      // Never below the prior: a cold language server answers its first requests
      // slowly, and a cut request reads to the model as "no callers".
      floorMs: priorMs,
      ceilingMs: LSP_DEADLINE_CEILING_MS,
      priorMs
    };
    const deadline = resolveDeadline(key, bounds);
    const started = performance.now();
    try {
      const result = await this.send(method, params, deadline.ms);
      recordDuration(key, performance.now() - started, "ok");
      return result;
    } catch (error) {
      if (error instanceof LspRequestTimeoutError) {
        recordDuration(key, deadline.ms, "timeout");
        throw new LspRequestTimeoutError(method, deadline.ms, describeCut(deadline));
      }
      recordDuration(key, performance.now() - started, "error");
      throw error;
    }
  }

  private async send(method: string, params: unknown, timeoutMs: number): Promise<unknown> {
    if (!this.proc?.stdin.writable || this.closed) {
      throw new Error(this.deathReason ?? "LSP transport not connected");
    }
    const id = this.nextId++;
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        // The server is told to stop working on an answer nobody waits for.
        this.notify("$/cancelRequest", { id });
        reject(new LspRequestTimeoutError(method, timeoutMs));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.writeMessage({ jsonrpc: "2.0", id, method, params });
    });
  }

  async shutdown(): Promise<void> {
    if (!this.proc || this.closed) return;
    try {
      await this.send("shutdown", null, 1_000);
    } catch (error) {
      // Server may already be gone.
      noteSuppressedError("jsonrpc-stdio.shutdown", error, "probe");
    }
    this.notify("exit");
    this.kill();
  }

  /** Stop the child without the protocol handshake: SIGTERM, then SIGKILL if it lingers. */
  kill(): void {
    const proc = this.proc;
    if (!proc) return;
    this.failPending(new Error("LSP process killed"));
    this.closed = true;
    this.proc = null;
    terminate(proc);
  }

  /** The child is gone: fail what waits on it so the next `spawn` starts a fresh one. */
  private markDead(proc: ChildProcessWithoutNullStreams, reason: string): void {
    if (this.proc !== proc) return;
    const tail = this.stderrTail.trim().slice(-STDERR_IN_ERROR_CHARS);
    this.deathReason = tail ? `${reason}: ${tail}` : reason;
    this.failPending(new Error(this.deathReason));
    this.closed = true;
    this.proc = null;
  }

  private writeMessage(message: JsonRpcMessage): void {
    if (!this.proc?.stdin.writable) return;
    const body = JSON.stringify(message);
    const frame = `Content-Length: ${Buffer.byteLength(body, "utf8")}\r\n\r\n${body}`;
    this.proc.stdin.write(frame, "utf8");
  }

  private drainBuffer(): void {
    let buffer = this.chunks.length === 1 ? this.chunks[0]! : Buffer.concat(this.chunks);
    while (true) {
      const headerEnd = buffer.indexOf("\r\n\r\n");
      if (headerEnd < 0) {
        this.frameBytesNeeded = 0;
        break;
      }

      const header = buffer.subarray(0, headerEnd).toString("utf8");
      const match = /Content-Length:\s*(\d+)/i.exec(header);
      if (!match?.[1]) {
        buffer = buffer.subarray(headerEnd + 4);
        continue;
      }

      const contentLength = Number.parseInt(match[1], 10);
      const bodyStart = headerEnd + 4;
      if (buffer.length < bodyStart + contentLength) {
        this.frameBytesNeeded = bodyStart + contentLength;
        break;
      }

      const body = buffer.subarray(bodyStart, bodyStart + contentLength).toString("utf8");
      buffer = buffer.subarray(bodyStart + contentLength);
      this.handleMessage(body);
    }
    this.chunks = buffer.length > 0 ? [buffer] : [];
    this.buffered = buffer.length;
  }

  private handleMessage(raw: string): void {
    let message: JsonRpcMessage;
    try {
      message = JSON.parse(raw) as JsonRpcMessage;
    } catch (error) {
      noteSuppressedError("jsonrpc-stdio.handleMessage", error, "probe");
      return;
    }

    if (message.method) {
      if (message.id === undefined) {
        this.notificationHandlers.get(message.method)?.(message.params);
      } else if (message.id !== null) {
        this.answerServerRequest(message.id, message.method, message.params);
      }
      return;
    }

    if (message.id === undefined || message.id === null) return;
    const numericId = typeof message.id === "number" ? message.id : Number(message.id);
    const pending = this.pending.get(numericId);
    if (!pending) return;

    clearTimeout(pending.timer);
    this.pending.delete(numericId);
    if (message.error) {
      pending.reject(new Error(message.error.message || "LSP request failed"));
      return;
    }
    pending.resolve(message.result);
  }

  private answerServerRequest(id: number | string, method: string, params: unknown): void {
    const handler = this.requestHandlers.get(method);
    if (!handler) {
      this.writeMessage({
        jsonrpc: "2.0",
        id,
        error: { code: METHOD_NOT_FOUND, message: `Method not found: ${method}` }
      });
      return;
    }
    try {
      this.writeMessage({ jsonrpc: "2.0", id, result: handler(params) ?? null });
    } catch (error) {
      this.writeMessage({
        jsonrpc: "2.0",
        id,
        error: { code: INTERNAL_ERROR, message: unknownErrorMessage(error) }
      });
    }
  }

  private failPending(error: Error): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }
}

function terminate(proc: ChildProcessWithoutNullStreams): void {
  if (proc.exitCode !== null || proc.signalCode !== null) return;
  proc.kill("SIGTERM");
  const timer = setTimeout(() => {
    if (proc.exitCode === null && proc.signalCode === null) proc.kill("SIGKILL");
  }, KILL_GRACE_MS);
  timer.unref();
  proc.once("exit", () => clearTimeout(timer));
}
