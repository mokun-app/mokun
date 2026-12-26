/**
 * `execFile` for git and similar CLIs, contained by the same OS sandbox plan as
 * shell tools.
 */
import { type ChildProcess, spawn } from "node:child_process";
import {
  type LearnedRun,
  describeCut,
  type LearnedDeadlineSpec,
  startLearnedDeadline
} from "../utils/learned-deadline.js";
import { resolveShellSpawnPlan } from "./index.js";
import { buildUserToolEnv } from "../platform/user-tool-env.js";
import { toError } from "../utils/unknown-error.js";

/** Output, `maxBuffer`, deadline and exit of one contained exec; `finish` takes the first verdict. */
function superviseContainedExec(
  child: ChildProcess,
  run: {
    file: string;
    args: string[];
    timeoutMs: number | undefined;
    maxBuffer: number;
    learned: LearnedRun | undefined;
    finish: (
      error: Error | null,
      stdout: string,
      stderr: string,
      ended?: "ok" | "timeout" | "error"
    ) => void;
  }
): void {
  const { file, args, timeoutMs, maxBuffer, learned, finish } = run;
  let stdout = "";
  let stderr = "";
  const onChunk = (which: "stdout" | "stderr", chunk: Buffer): void => {
    if (which === "stdout") stdout += chunk.toString();
    else stderr += chunk.toString();
    if (stdout.length + stderr.length > maxBuffer) {
      child.kill("SIGKILL");
      finish(new Error(`${file} exceeded maxBuffer`), stdout, stderr);
    }
  };
  child.stdout?.on("data", (chunk: Buffer) => onChunk("stdout", chunk));
  child.stderr?.on("data", (chunk: Buffer) => onChunk("stderr", chunk));
  const timer =
    typeof timeoutMs === "number"
      ? setTimeout(() => {
          child.kill("SIGKILL");
          const cut = learned ? ` (${describeCut(learned.deadline)})` : "";
          finish(new Error(`${file} timed out${cut}`), stdout, stderr, "timeout");
        }, timeoutMs)
      : null;
  child.on("error", (err) => {
    if (timer) clearTimeout(timer);
    finish(err, stdout, stderr);
  });
  child.on("close", (code) => {
    if (timer) clearTimeout(timer);
    if (code === 0) {
      finish(null, stdout, stderr, "ok");
      return;
    }
    finish(new Error(`Command failed: ${file} ${args.join(" ")}\n${stderr}`), stdout, stderr, "ok");
  });
}

/**
 * argv execFile for git / similar CLIs, routed through the same OS sandbox
 * plan as shell tools. Default `fullNetwork: true` because remotes are the
 * job (push/fetch); filesystem still follows the runtime sandbox config.
 */
export function runContainedExecFile(
  file: string,
  args: string[],
  options: {
    cwd: string;
    timeout?: number;
    /** A learned deadline instead of the fixed `timeout`. */
    learn?: LearnedDeadlineSpec;
    maxBuffer?: number;
    extraEnv?: Record<string, string>;
    fullNetwork?: boolean;
  }
): Promise<{ stdout: string; stderr: string }> {
  const learned = options.learn ? startLearnedDeadline(options.learn) : undefined;
  const timeoutMs = learned?.deadline.ms ?? options.timeout;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (
      error: Error | null,
      stdout: string,
      stderr: string,
      ended: "ok" | "timeout" | "error" = "error"
    ): void => {
      if (settled) return;
      settled = true;
      learned?.settle(ended);
      if (error) {
        const wrapped = error as Error & { stdout?: string; stderr?: string };
        wrapped.stdout = stdout;
        wrapped.stderr = stderr;
        reject(wrapped);
        return;
      }
      resolve({ stdout, stderr });
    };
    try {
      const plan = resolveShellSpawnPlan({
        command: "",
        workspaceRoot: options.cwd,
        env: buildUserToolEnv(options.extraEnv ?? {}),
        wrapCommand: (cmd) => cmd,
        transport: "pipe",
        directArgv: [file, ...args],
        config: { fullNetwork: options.fullNetwork !== false }
      });
      const binary = plan.argv[0];
      if (!binary) {
        finish(new Error("contained exec missing executable"), "", "");
        return;
      }
      const child = spawn(binary, plan.argv.slice(1), {
        cwd: options.cwd,
        env: plan.env,
        stdio: ["ignore", "pipe", "pipe"]
      });
      superviseContainedExec(child, {
        file,
        args,
        timeoutMs,
        maxBuffer: options.maxBuffer ?? 1024 * 1024,
        learned,
        finish
      });
    } catch (error) {
      finish(toError(error), "", "");
    }
  });
}
