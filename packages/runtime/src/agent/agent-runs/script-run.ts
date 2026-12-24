/**
 * The execution of a script agent's command (`mode: script`): through the
 * shell sandbox plan (`resolveShellPlan`, the one that contains shell tools),
 * in the project folder, no model call. Output is capped; a run that outlives
 * its learned deadline or is aborted is killed with its process group, and so is
 * one still running when this process exits.
 */

import { StringDecoder } from "node:string_decoder";
import { spawn } from "node:child_process";

import { resolveShellPlan } from "../../tools/definitions/handlers/shell/shell-spawn.js";
import { killProcessGroup, trackProcessGroup } from "../../platform/process-group.js";
import { describeCut, opClass, startLearnedDeadline } from "../../utils/learned-deadline.js";
import { graphemeCutIndex } from "../../utils/text-segmentation.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

export interface ScriptRunResult {
  /** 0 = success; -1 when the command never ran or was cut. */
  exitCode: number;
  stdout: string;
  stderr: string;
  /** The command could not start, or the deadline or an abort ended it. */
  failure?: string;
}

/**
 * Characters kept per output stream: the first half and the last half, with the cut named.
 * @provenance cap
 */
const MAX_STREAM_CHARS = 64_000;
/** Prior and floor of the learned `exec:agent-script` deadline. @provenance prior */
const SCRIPT_PRIOR_MS = 600_000;
/** What a hung script may cost, however often scripts took long before. @provenance cap */
const SCRIPT_CEILING_MS = 3_600_000;

/**
 * One output stream, decoded as UTF-8 across chunk borders (a character split between
 * two chunks stays whole). Past the cap it keeps the head and the tail: a script's
 * verdict is usually in its last lines, its context in the first.
 */
export class BoundedOutput {
  private readonly decoder = new StringDecoder("utf8");
  private head = "";
  private tail = "";
  private overflowed = false;
  private dropped = 0;

  constructor(private readonly max: number = MAX_STREAM_CHARS) {}

  private get half(): number {
    return Math.floor(this.max / 2);
  }

  write(chunk: Buffer): void {
    this.append(this.decoder.write(chunk));
  }

  private append(text: string): void {
    if (!this.overflowed) {
      this.head += text;
      if (this.head.length <= this.max) return;
      this.overflowed = true;
      const headEnd = graphemeCutIndex(this.head, this.half);
      this.tail = this.head.slice(headEnd);
      this.head = this.head.slice(0, headEnd);
    } else {
      this.tail += text;
    }
    if (this.tail.length > this.half) {
      // Never cuts inside a grapheme; may keep a few characters more than half.
      const cut = graphemeCutIndex(this.tail, this.tail.length - this.half);
      this.dropped += cut;
      this.tail = this.tail.slice(cut);
    }
  }

  /** The kept text; the cut is marked where it fell. */
  text(): string {
    this.append(this.decoder.end());
    return this.overflowed
      ? `${this.head}\n[... ${this.dropped} characters omitted ...]\n${this.tail}`
      : this.head;
  }
}

export function runAgentScript(input: {
  command: string;
  cwd: string;
  /** Stops the command's process group. */
  signal?: AbortSignal;
}): Promise<ScriptRunResult> {
  const learned = startLearnedDeadline({
    key: opClass("exec", "agent-script"),
    priorMs: SCRIPT_PRIOR_MS,
    ceilingMs: SCRIPT_CEILING_MS
  });
  return new Promise((resolve) => {
    const out = new BoundedOutput();
    const err = new BoundedOutput();
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    let onAbort: (() => void) | undefined;
    const finish = (exitCode: number, ended: "ok" | "timeout" | "error", failure?: string) => {
      if (settled) return;
      settled = true;
      learned.settle(ended);
      clearTimeout(timer);
      if (onAbort) input.signal?.removeEventListener("abort", onAbort);
      resolve({
        exitCode,
        stdout: out.text(),
        stderr: err.text(),
        ...(failure ? { failure } : {})
      });
    };
    if (input.signal?.aborted) {
      finish(-1, "error", "cancelled before start");
      return;
    }
    try {
      const plan = resolveShellPlan({
        command: input.command,
        workspaceRoot: input.cwd,
        transport: "pipe"
      });
      const child = spawn(plan.binary, plan.args, {
        cwd: input.cwd,
        env: plan.env,
        detached: true,
        stdio: ["ignore", "pipe", "pipe"]
      });
      const release = trackProcessGroup(child.pid);
      const stop = (ended: "timeout" | "error", reason: string): void => {
        killProcessGroup(child.pid);
        finish(-1, ended, reason);
      };
      timer = setTimeout(
        () => stop("timeout", `timed out (${describeCut(learned.deadline)})`),
        learned.deadline.ms
      );
      onAbort = () => stop("error", "cancelled");
      input.signal?.addEventListener("abort", onAbort, { once: true });
      child.stdout?.on("data", (chunk: Buffer) => out.write(chunk));
      child.stderr?.on("data", (chunk: Buffer) => err.write(chunk));
      child.on("error", (error) => {
        release();
        finish(-1, "error", unknownErrorMessage(error));
      });
      child.on("close", (code) => {
        release();
        finish(code ?? -1, "ok");
      });
    } catch (error) {
      finish(-1, "error", unknownErrorMessage(error));
    }
  });
}
