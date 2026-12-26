/**
 * What a failed or harness-stopped git call reports back, and the ref probe that
 * tells whether a stopped commit or push went through.
 */

import { gitDeadline, upcomingDeadlineMs } from "../../platform/learned-exec.js";
import type { LearnedDeadlineSpec } from "../../utils/learned-deadline.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { runHostProgram } from "../../workspace/host-git.js";

/**
 * Last lines of a failed git command's output quoted in the error.
 * @provenance design
 */
const FAILURE_OUTPUT_TAIL_LINES = 20;

/**
 * Why a git call failed: git reports "nothing to commit", hook output and
 * rejected pushes on stdout while `error.message` carries only stderr, so the
 * tail of stdout rides along.
 */
export function gitErrorDetail(error: unknown): string {
  const message = unknownErrorMessage(error, "Unknown git error");
  const tail = outputTail(error);
  return tail && !message.includes(tail) ? `${message}\n${tail}` : message;
}

export function outputTail(error: unknown): string {
  const stdout = (error as { stdout?: unknown } | null)?.stdout;
  if (typeof stdout !== "string") return "";
  return stdout.trim().split("\n").slice(-FAILURE_OUTPUT_TAIL_LINES).join("\n");
}

/** The tip a ref points at, or "" when it does not exist. */
export async function refTip(workspaceRoot: string, ref: string): Promise<string> {
  try {
    const { stdout } = await runHostProgram("git", ["rev-parse", "--verify", "-q", ref], {
      cwd: workspaceRoot,
      learn: gitDeadline("rev-parse", 5000)
    });
    return stdout.trim();
  } catch (error) {
    noteSuppressedError("git-failure.refTip", error, "probe");
    return "";
  }
}

/**
 * What the model is told when the harness killed a hook-running or remote git
 * call at its deadline: that it was the harness, after how long, and whether
 * the repository shows the operation as done (so it neither retries a commit
 * that exists nor assumes one that does not).
 */
export function stoppedByHarness(afterMs: number, completed: boolean) {
  return { by: "harness" as const, afterMs, completed };
}

/** After a cut the class waits longer: say so, or the model reads the cut as final. */
export function retryWait(next: LearnedDeadlineSpec, cutMs: number): string {
  const nextMs = upcomingDeadlineMs(next);
  return nextMs > cutMs ? ` A retry waits up to ${nextMs} ms.` : "";
}
