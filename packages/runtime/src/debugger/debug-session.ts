/**
 * One program under a debugger. The session is always in one of three states
 * (running, stopped, ended); a call that lets the program run waits until it
 * stops again and reports where, with the values in reach.
 */

import { signalProcessGroup, trackProcessGroup } from "../platform/process-group.js";
import { isOsShellSandboxActive } from "../sandbox/sandbox-platform.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { startDebugAdapter, type DebugAdapterProcess } from "./debug-adapter-process.js";
import type { DebugTarget } from "./debug-target.js";
import { DapClient } from "./dap-client.js";
import type {
  DapBreakpointAnswer,
  DapCapabilities,
  DapEvent,
  DapStackFrame,
  DapStoppedEvent
} from "./dap-types.js";
import {
  clipValue,
  describeBreakpoint,
  placeOfFrame,
  readLocals,
  readStack,
  readStopReason
} from "./debug-inspection.js";

/**
 * What one question to the adapter may take; it answers from a stopped program.
 * @provenance cap
 */
const REQUEST_TIMEOUT_MS = 15_000;
/**
 * What the start may take: Delve compiles the program first.
 * @provenance cap
 */
const LAUNCH_TIMEOUT_MS = 120_000;
/**
 * Time the adapter gets to end the program before both are killed.
 * @provenance cap
 */
const DISCONNECT_TIMEOUT_MS = 2_000;
/**
 * Program output kept until the next report, from its end.
 * @provenance cap
 */
const OUTPUT_TAIL_CHARS = 8_000;

export interface DebugBreakpoint {
  /** Absolute path. */
  file: string;
  line: number;
  condition?: string;
}

export type DebugMove = "continue" | "next" | "stepIn" | "stepOut";

export interface DebugReport {
  state: "running" | "stopped" | "ended";
  [key: string]: unknown;
}

export interface DebugSessionStart {
  target: DebugTarget;
  workspaceRoot: string;
  breakpoints: DebugBreakpoint[];
  approvedOutsideSandbox: boolean;
}

export class DebugSession {
  private state: DebugReport["state"] = "running";
  private stopped: DapStoppedEvent = {};
  private endReason: string | undefined;
  private exitCode: number | undefined;
  private outputTail = "";
  private capabilities: DapCapabilities = {};
  private breakpointFiles = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private readonly seen = new Set<string>();
  /** The program itself, where it leads a process group of its own. */
  private program: { pid: number; release: () => void } | undefined;
  private client!: DapClient;
  private adapter!: DebugAdapterProcess;

  private constructor(private readonly options: DebugSessionStart) {}

  static async start(options: DebugSessionStart): Promise<{
    session: DebugSession;
    breakpoints: string[];
  }> {
    const session = new DebugSession(options);
    session.adapter = await startDebugAdapter({
      target: options.target,
      workspaceRoot: options.workspaceRoot,
      approvedOutsideSandbox: options.approvedOutsideSandbox,
      onExit: (reason) => session.end(reason)
    });
    session.client = new DapClient(session.adapter.input, session.adapter.output, (event) =>
      session.receive(event)
    );
    if (session.endReason !== undefined) session.client.close(session.endReason);
    try {
      return { session, breakpoints: await session.launch() };
    } catch (error) {
      session.adapter.kill();
      throw error;
    }
  }

  get ended(): boolean {
    return this.state === "ended";
  }

  /** Lets the program run on; the report comes when it stops, ends or `waitMs` have passed. */
  async move(move: DebugMove, waitMs: number, signal?: AbortSignal): Promise<DebugReport> {
    if (this.state === "stopped") {
      const { threadId } = this.stopped;
      this.state = "running";
      try {
        await this.ask(move, { threadId });
      } catch (error) {
        if (!this.ended) this.state = "stopped";
        throw error;
      }
    }
    return this.report(waitMs, signal);
  }

  async pause(waitMs: number, signal?: AbortSignal): Promise<DebugReport> {
    if (this.state === "running") {
      const { threads } = await this.ask<{ threads?: Array<{ id: number }> }>("threads");
      const threadId = this.stopped.threadId ?? threads?.[0]?.id;
      await this.ask("pause", { threadId });
    }
    return this.report(waitMs, signal);
  }

  async evaluate(expression: string, frameIndex: number): Promise<string> {
    const frame = await this.frameAt(frameIndex);
    // Never `repl`: lldb reads that context as its command line, not as an expression.
    const { result } = await this.ask<{ result?: string }>("evaluate", {
      expression,
      frameId: frame.id,
      context: "watch"
    });
    return clipValue(result ?? "");
  }

  /** The variables of one frame of the stack. */
  async variables(frameIndex: number): Promise<Record<string, string>> {
    const frame = await this.frameAt(frameIndex);
    return readLocals(this.ask, frame.id);
  }

  /** Replaces every breakpoint; returns where each one landed. */
  async setBreakpoints(breakpoints: readonly DebugBreakpoint[]): Promise<string[]> {
    const byFile = new Map<string, DebugBreakpoint[]>();
    for (const file of this.breakpointFiles) byFile.set(file, []);
    for (const breakpoint of breakpoints) {
      byFile.set(breakpoint.file, [...(byFile.get(breakpoint.file) ?? []), breakpoint]);
    }
    const placed: string[] = [];
    for (const [file, wanted] of byFile) {
      const { breakpoints: answers = [] } = await this.ask<{
        breakpoints?: DapBreakpointAnswer[];
      }>("setBreakpoints", {
        source: { path: file },
        breakpoints: wanted.map(({ line, condition }) => ({
          line,
          ...(condition ? { condition } : {})
        }))
      });
      wanted.forEach((breakpoint, index) =>
        placed.push(describeBreakpoint(this.options.workspaceRoot, breakpoint, answers[index]))
      );
    }
    this.breakpointFiles = new Set(breakpoints.map(({ file }) => file));
    return placed;
  }

  /** What the program is doing now, waiting up to `waitMs` for it to stop or end. */
  async report(waitMs: number, signal?: AbortSignal): Promise<DebugReport> {
    await this.until(() => this.state !== "running", waitMs, signal);
    const output = this.takeOutput();
    // The field a blocking wait reports its timeout in (`resultTimedOutWaiting`).
    if (this.state === "running") return { state: "running", timed_out_waiting: true, ...output };
    if (this.state === "ended") {
      return {
        state: "ended",
        ...(this.exitCode === undefined ? {} : { exitCode: this.exitCode }),
        ...output
      };
    }
    const frames = await this.stack();
    const top = frames[0];
    const place = (frame: DapStackFrame): string => placeOfFrame(this.options.workspaceRoot, frame);
    return {
      state: "stopped",
      reason: await readStopReason(this.ask, this.stopped, this.capabilities),
      ...(top ? { at: place(top), locals: await readLocals(this.ask, top.id) } : {}),
      stack: frames.map((frame, index) => `${index} ${frame.name} ${place(frame)}`.trim()),
      ...output
    };
  }

  /** Ends the program and the debugger. */
  async stop(): Promise<void> {
    if (!this.ended) {
      try {
        await this.client.request("disconnect", { terminateDebuggee: true }, DISCONNECT_TIMEOUT_MS);
      } catch (error) {
        noteSuppressedError("debug-session.disconnect", error, "best-effort");
      }
    }
    this.kill();
  }

  /** Ends both at once, without the debugger's goodbye (the process is exiting). */
  kill(): void {
    this.adapter.kill();
    if (this.program) signalProcessGroup(this.program.pid, "SIGKILL");
    this.releaseProgram();
    this.end("stopped");
  }

  private async launch(): Promise<string[]> {
    this.capabilities = await this.ask<DapCapabilities>("initialize", {
      clientID: "mokun",
      adapterID: this.options.target.adapter,
      pathFormat: "path",
      linesStartAt1: true,
      columnsStartAt1: true
    });
    let refused: unknown;
    const launched = this.client
      .request("launch", this.options.target.launch, LAUNCH_TIMEOUT_MS)
      .catch((error: unknown) => {
        refused = error;
        this.notify();
      });
    await this.until(
      () => this.seen.has("initialized") || refused !== undefined || this.ended,
      LAUNCH_TIMEOUT_MS
    );
    if (refused !== undefined) throw refused;
    if (!this.seen.has("initialized")) {
      throw new Error(this.endReason ?? "the debugger did not get ready");
    }
    const placed = await this.setBreakpoints(this.options.breakpoints);
    const filters = this.capabilities.exceptionBreakpointFilters ?? [];
    await this.ask("setExceptionBreakpoints", {
      filters: filters.filter((entry) => entry.default === true).map((entry) => entry.filter)
    });
    if (this.capabilities.supportsConfigurationDoneRequest) await this.ask("configurationDone");
    await launched;
    if (refused !== undefined) throw refused;
    return placed;
  }

  private readonly ask = <T>(command: string, args: Record<string, unknown> = {}): Promise<T> =>
    this.client.request<T>(command, args, REQUEST_TIMEOUT_MS);

  private receive({ event, body }: DapEvent): void {
    this.seen.add(event);
    if (event === "output" && typeof body.output === "string" && body.category !== "telemetry") {
      this.outputTail = (this.outputTail + body.output).slice(-OUTPUT_TAIL_CHARS);
    } else if (event === "stopped") {
      this.stopped = body;
      this.state = "stopped";
    } else if (event === "exited" && typeof body.exitCode === "number") {
      this.exitCode = body.exitCode;
    } else if (event === "process") {
      this.keepProgram(body);
    } else if (event === "terminated") {
      this.releaseProgram();
      this.state = "ended";
    }
    this.notify();
  }

  /**
   * debugpy puts the program into a group of its own, which outlives a killed
   * adapter. Under bubblewrap the reported id counts inside the sandbox and
   * names some other process out here; there the sandbox ends the program.
   */
  private keepProgram({ systemProcessId: pid }: Record<string, unknown>): void {
    if (typeof pid !== "number" || this.program) return;
    if (process.platform === "linux" && isOsShellSandboxActive()) return;
    this.program = { pid, release: trackProcessGroup(pid) };
  }

  private releaseProgram(): void {
    this.program?.release();
    this.program = undefined;
  }

  private end(reason: string): void {
    this.state = "ended";
    this.endReason ??= reason;
    // The adapter can be gone before the client that speaks to it exists.
    (this.client as DapClient | undefined)?.close(reason);
    this.notify();
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener();
  }

  private until(done: () => boolean, waitMs: number, signal?: AbortSignal): Promise<void> {
    if (done() || signal?.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      const finish = (): void => {
        clearTimeout(timer);
        this.listeners.delete(check);
        signal?.removeEventListener("abort", finish);
        resolve();
      };
      const check = (): void => {
        if (done()) finish();
      };
      const timer = setTimeout(finish, waitMs);
      this.listeners.add(check);
      signal?.addEventListener("abort", finish, { once: true });
    });
  }

  private takeOutput(): { output?: string } {
    const output = this.outputTail.trimEnd();
    this.outputTail = "";
    return output ? { output } : {};
  }

  private stack(): Promise<DapStackFrame[]> {
    return readStack(this.ask, this.stopped.threadId);
  }

  private async frameAt(index: number): Promise<DapStackFrame> {
    if (this.state !== "stopped") throw new Error(`the program is ${this.state}, not stopped`);
    const frame = (await this.stack())[index];
    if (!frame) throw new Error(`the stack has no frame ${index}`);
    return frame;
  }
}
