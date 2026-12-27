/**
 * The git tool's reads (branch, status, diff, log, upstream): what the agent
 * triggers, not the app's own git display (`workspace/host-git.ts`). They run on every
 * machine, inside the OS sandbox where there is one and directly on the host
 * where there is none, so the call itself keeps the repository from running a
 * program or reaching the network (`workspace/git-read-hardening.ts`).
 */

import { gitDeadline } from "../../platform/learned-exec.js";
import { runContainedExecFile } from "../../sandbox/run-user-command.js";
import type { LearnedDeadlineSpec } from "../../utils/learned-deadline.js";
import {
  GIT_READ_ENV,
  GIT_READ_PROBE_MAX_BYTES,
  gitReadArgs,
  gitReadFilterSettings
} from "../../workspace/git-read-hardening.js";
import { HOST_GIT_LOCALE_ENV } from "../../workspace/host-git.js";

export interface GitReadOptions {
  cwd: string;
  maxBuffer?: number;
  /** A learned deadline. */
  learn?: LearnedDeadlineSpec;
}

function contained(argv: string[], options: GitReadOptions) {
  return runContainedExecFile("git", argv, {
    ...options,
    extraEnv: { ...HOST_GIT_LOCALE_ENV, ...GIT_READ_ENV }
  });
}

/** Run one read; rejects on a non-zero exit, or when it cannot be hardened. */
export async function gitRead(
  args: string[],
  options: GitReadOptions
): Promise<{ stdout: string; stderr: string }> {
  const filterOff = await gitReadFilterSettings(args, async (probe) => {
    const { stdout } = await contained(gitReadArgs(probe), {
      cwd: options.cwd,
      maxBuffer: GIT_READ_PROBE_MAX_BYTES,
      learn: gitDeadline("read-probe", 10_000)
    });
    return stdout;
  });
  return contained(gitReadArgs(args, filterOff), options);
}
