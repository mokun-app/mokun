/**
 * Run goal — what the user's request TERMINATES in.
 *
 * Every turn budget and recovery mode in this loop assumes a request that ends
 * in a workspace write, and says so: `read_thrash` demands `write_known_path`
 * with `allowedToolFamilies: ["repair edit"]`, the explore budget demands an
 * edit first and mentions the answer second. For "find the bugs and list them"
 * there is nothing to edit, so the required action is unreachable and the exit
 * condition can never be met — the model reads on, because the only move the
 * harness named is one the task forbids. An exit nobody can take is not an
 * exit: not a tool that is missing from the wire, but a TERMINAL MOVE that is
 * missing from the task.
 *
 * So the goal is derived ONCE per run from the user's request and every plane
 * that names a next action reads it: budgets size themselves for it
 * (`explore-budget-policy.ts`) and recovery modes name the terminal move it
 * actually admits (`recovery-mode.ts`). Detection is deliberately asymmetric —
 * `"change"` is the default; an `ask` (the multilingual overlay's view) or the
 * investigate overlay widen it, never a word list (`task-harness-submit-views.ts`
 * `actClassRunGoal`), and `request_run_goal` is the model's correction path.
 */

/** What the request ends in: a workspace change, or an answer. */
export type RunGoal = "change" | "investigate";

/** One successful reclassification per submit — thrash protection for local models. */
export const MAX_RUN_GOAL_OVERRIDES_PER_SUBMIT = 1;

export function parseRunGoal(value: unknown): RunGoal | null {
  if (value === "change" || value === "investigate") return value;
  return null;
}

export type RunGoalOverrideVerdict =
  | { status: "apply"; goal: RunGoal }
  | { status: "noop"; goal: RunGoal }
  | { status: "reject"; code: "invalid_goal" | "override_exhausted"; message: string };

export function evaluateRunGoalOverride(input: {
  current: RunGoal;
  requested: unknown;
  overrideCount: number;
}): RunGoalOverrideVerdict {
  const goal = parseRunGoal(input.requested);
  if (!goal) {
    return {
      status: "reject",
      code: "invalid_goal",
      message: 'goal must be "change" or "investigate"'
    };
  }
  if (goal === input.current) {
    return { status: "noop", goal };
  }
  if (input.overrideCount >= MAX_RUN_GOAL_OVERRIDES_PER_SUBMIT) {
    return {
      status: "reject",
      code: "override_exhausted",
      message:
        `Run goal was already switched once this submit (limit ${MAX_RUN_GOAL_OVERRIDES_PER_SUBMIT}). ` +
        "Continue under the current goal, or finish and start a new request."
    };
  }
  return { status: "apply", goal };
}

/** What the new goal means for the rest of the run; the tool result carries it as `posture`. */
export function describeRunGoalPosture(goal: RunGoal): string {
  if (goal === "investigate") {
    return (
      "This request terminates in an answer/findings list — not a workspace write. " +
      "Browse with high-rung locate tools when useful, then deliver the user-facing answer. " +
      "Do not invent edits the user did not ask for."
    );
  }
  return "This request terminates in a workspace change. Edit known paths, verify, then Done.";
}
