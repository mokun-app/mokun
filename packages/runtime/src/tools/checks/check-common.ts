/**
 * What the check runners share: the result shape, the learned-deadline bounds,
 * output truncation, the rail line while a check runs, and the guard that turns
 * a throw into a failed check.
 */

import {
  describeUnavailable,
  runUserCommandDetailed,
  type UserCommandOutcome
} from "../../platform/run-user-command.js";
import { reportToolProgress } from "../tool-progress.js";
import { phrase } from "../../agent/presentation/display-catalog/render-phrase.js";
import type { StepProseKey } from "../../agent/presentation/display-catalog/step-prose-en.js";
import { opClass, type LearnedDeadlineSpec } from "../../utils/learned-deadline.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { truncate, truncateStart } from "../../utils/text-utils.js";

export const SPAWN_TIMEOUT_MS = 12_000; // @provenance prior
export const QUICK_LINT_TIMEOUT_MS = 5_000; // @provenance prior
/**
 * Caps: what a hung check may cost one verify pass; the per-write quick checks stay short.
 * @provenance cap
 */
export const CHECK_CEILING_MS = 120_000;
// @provenance cap
export const QUICK_CHECK_CEILING_MS = 15_000;
// @provenance cap
export const AUDIT_CEILING_MS = 60_000;
export function checkDeadline(
  check: string,
  priorMs: number,
  ceilingMs: number = CHECK_CEILING_MS,
  sizeClass?: string
): LearnedDeadlineSpec {
  return {
    key: sizeClass ? opClass("lint", check, sizeClass) : opClass("lint", check),
    priorMs,
    ceilingMs
  };
}
export const MAX_OUTPUT_CHARS = 2_400;
// @provenance design
export const VERDICT_EXCERPT_CHARS = 320;

export interface LintCheckResult {
  check: string;
  success: boolean;
  skipped?: boolean;
  skipReason?: string;
  /** The command could not run (it did not start, or its deadline cut it) — as opposed to not applying. */
  unavailable?: boolean;
  /** The project has nothing this check looks at (no tsconfig, no config, no such files): a disk fact, not open work. */
  notApplicable?: boolean;
  /** The deadline ended the check before it could judge: not checked, neither passed nor failed. */
  cut?: string;
  output: string;
  /**
   * The part of a chronological log that carries its verdict (the end), for a
   * consumer that shows only a short excerpt. Present means `output` is a log:
   * a path inside it is as likely a passed unit as the failing one, so no
   * consumer derives a file target from it.
   */
  evidence?: string;
  durationMs: number;
}

/** A check that could not run (or was cut by its deadline): skipped, never a finding. */
export function unavailableCheck(
  check: string,
  what: string,
  outcome: UserCommandOutcome
): LintCheckResult {
  return {
    check,
    success: true,
    skipped: true,
    skipReason: describeUnavailable(what, outcome),
    unavailable: true,
    ...(outcome.timedOut && outcome.cut ? { cut: outcome.cut } : {}),
    output: "",
    durationMs: 0
  };
}

/** The last whole lines of a machine log within the excerpt budget (code units, not human text), on one line. */
export function verdictExcerpt(log: string): string {
  const end = truncateStart(log, VERDICT_EXCERPT_CHARS, "");
  const wholeLines = end === log ? end : end.slice(end.indexOf("\n") + 1);
  return wholeLines.replace(/\s+/g, " ").trim();
}

export function truncateOutput(text: string): string {
  return truncate(text, MAX_OUTPUT_CHARS, "\n…[truncated]");
}

export function runCommand(
  command: string,
  args: string[],
  cwd: string,
  deadline: LearnedDeadlineSpec
): Promise<UserCommandOutcome> {
  return runUserCommandDetailed(command, args, cwd, deadline);
}

/** Rail line while a check runs (`tools/tool-progress.ts`), a display-catalog key per check. */
const CHECK_ACTIVITY: Record<string, StepProseKey> = {
  typecheck: "progress.check.typecheck",
  eslint: "progress.check.eslint",
  "python-lint": "progress.check.python_lint",
  "node-syntax": "progress.check.node_syntax",
  audit: "progress.check.audit",
  test: "progress.check.test"
};

export async function timedCheck(
  check: string,
  fn: () => Promise<LintCheckResult>
): Promise<LintCheckResult> {
  const activityKey = CHECK_ACTIVITY[check];
  reportToolProgress({
    activity: activityKey ? phrase(activityKey) : phrase("progress.running_named", { check })
  });
  const started = Date.now();
  try {
    const result = await fn();
    return { ...result, durationMs: Date.now() - started };
  } catch (error) {
    return {
      check,
      success: false,
      output: unknownErrorMessage(error),
      durationMs: Date.now() - started
    };
  }
}
