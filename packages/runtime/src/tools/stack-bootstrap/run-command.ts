import {
  runUserCommand,
  runUserCommandDetailed,
  type CommandDeadline,
  type UserCommandOutcome
} from "../../platform/run-user-command.js";
import { opClass, type LearnedDeadlineSpec } from "../../utils/learned-deadline.js";

/** Install-class commands (rare per installation) keep this fixed deadline. */
const DEFAULT_TIMEOUT_MS = 300_000;
/**
 * Deadline until a build or bootstrap check has latency samples on this machine.
 * @provenance prior
 */
export const BUILD_TIMEOUT_MS = 300_000;
/**
 * Cap: what a hung build may cost one verify pass.
 * @provenance cap
 */
const BUILD_CEILING_MS = 900_000;

/** Learned deadline of one build-class check (`build:cargo-build`, `build:next-build`, …); `target` is a fixed check name. */
export function buildDeadline(
  target: string,
  priorMs = BUILD_TIMEOUT_MS,
  ceilingMs = BUILD_CEILING_MS
): LearnedDeadlineSpec {
  return { key: opClass("build", target), priorMs, ceilingMs };
}

export function tailOutput(stdout: string, stderr: string, lines = 20): string {
  const combined = [stdout, stderr].filter(Boolean).join("\n").trim();
  return combined.split("\n").slice(-lines).join("\n") || combined;
}

/** Stack-bootstrap binding of the shared spawn plane (own default timeout). */
export function runCommand(
  command: string,
  args: string[],
  cwd: string,
  deadline: CommandDeadline = DEFAULT_TIMEOUT_MS,
  env: Record<string, string> = {}
): Promise<{ code: number; stdout: string; stderr: string } | null> {
  return runUserCommand(command, args, cwd, deadline, env);
}

/** {@link runCommand} that also says whether the deadline cut the command. */
export function runCommandDetailed(
  command: string,
  args: string[],
  cwd: string,
  deadline: CommandDeadline = DEFAULT_TIMEOUT_MS,
  extraReadOnlyPaths: string[] = []
): Promise<UserCommandOutcome> {
  return runUserCommandDetailed(command, args, cwd, deadline, {}, extraReadOnlyPaths);
}
