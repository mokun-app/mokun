/**
 * One renderer run of the Office chain: the host process that dies with its
 * caller, and the learned deadline it runs under.
 */

import { execFileInProcessGroup } from "../../platform/process-group.js";
import { toolExecOptions } from "../../utils/bundled-tools.js";
import { failOpenBounds } from "../../utils/deadline.js";
import { opClass, type LearnedDeadlineSpec } from "../../utils/learned-deadline.js";

/**
 * Host helpers run through `execFileInProcessGroup`: every exit path — success,
 * timeout, error, a cancelled tool call — leaves no process behind (a hung
 * `qlmanage` once outlived its caller by hours).
 */
export function runHelper(
  file: string,
  args: readonly string[],
  timeout: number | LearnedDeadlineSpec,
  signal: AbortSignal | undefined,
  maxBuffer?: number
): Promise<{ stdout: string; stderr: string }> {
  return execFileInProcessGroup(file, args, {
    env: toolExecOptions().env,
    timeout,
    signal,
    maxBuffer
  });
}

/** Learned deadline of one renderer run; a render that times out falls through to the next engine. */
export function engineDeadline(
  engine: string,
  priorMs: number,
  capMs = Infinity
): LearnedDeadlineSpec {
  const bounds = failOpenBounds(priorMs);
  return {
    key: opClass("office-render", engine),
    priorMs: Math.min(priorMs, capMs),
    ceilingMs: Math.min(bounds.ceilingMs, capMs)
  };
}
