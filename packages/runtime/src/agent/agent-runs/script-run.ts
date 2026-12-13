/**
 * The execution of a script agent's command (`mode: script`): through the
 * shell sandbox plan (`resolveShellPlan`, the one that contains shell tools),
 * in the project folder, no model call. Output is capped; a run that outlives
 * its learned deadline is killed with its process group.
 */

import { StringDecoder } from "node:string_decoder";
import { spawn } from "node:child_process";

import { resolveShellPlan } from "../../tools/definitions/handlers/shell/shell-spawn.js";
import { killProcessGroup } from "../../platform/process-group.js";
import { describeCut, opClass, startLearnedDeadline } from "../../utils/learned-deadline.js";
import { graphemeCutIndex } from "../../utils/text-segmentation.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

export interface ScriptRunResult {
  /** 0 = success; -1 when the command never ran or was cut. */
  exitCode: number;
  stdout: string;
  stderr: string;
  /** The command could not start, or the deadline ended it. */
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

export function runAgentScript(input: { command: string; cwd: string }): Promise<ScriptRunResult> {
  const learned = startLearnedDeadline({
    key: opClass("exec", "agent-script"),
    priorMs: SCRIPT_PRIOR_MS,
    ceilingMs: SCRIPT_CEILING_MS
  });
  return new Promise((resolve) => {
    const out = new BoundedOutput();
    const err = new BoundedOutput();
    let settled = false;
    const finish = (exitCode: number, ended: "ok" | "timeout" | "error", failure?: string) => {
      if (settled) return;
      settled = true;
      learned.settle(ended);
      resolve({
        exitCode,
        stdout: out.text(),
        stderr: err.text(),
        ...(failure ? { failure } : {})
      });
    };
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
      const timer = setTimeout(() => {
        killProcessGroup(child.pid);
        finish(-1, "timeout", `timed out (${describeCut(learned.deadline)})`);
      }, learned.deadline.ms);
      child.stdout?.on("data", (chunk: Buffer) => out.write(chunk));
      child.stderr?.on("data", (chunk: Buffer) => err.write(chunk));
      child.on("error", (error) => {
        clearTimeout(timer);
        finish(-1, "error", unknownErrorMessage(error));
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        finish(code ?? -1, "ok");
      });
    } catch (error) {
      finish(-1, "error", unknownErrorMessage(error));
    }
  });
}
