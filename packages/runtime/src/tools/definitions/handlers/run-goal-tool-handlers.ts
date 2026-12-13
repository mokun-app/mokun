import {
  describeRunGoalPosture,
  evaluateRunGoalOverride,
  type RunGoal
} from "../../../agent/orchestrator/run-goal-policy.js";

export interface RunGoalStateSnapshot {
  current: RunGoal;
  overrideCount: number;
}

export interface RunGoalToolDeps {
  getRunGoalState?: () => RunGoalStateSnapshot | null;
  commitRunGoal?: (goal: RunGoal, meta: { reason?: string }) => void;
}

/** Dispatch request_run_goal. Returns null when `name` is not handled here. */
export function handleRunGoalTool(
  name: string,
  args: Record<string, unknown>,
  deps: RunGoalToolDeps
): string | null {
  if (name !== "request_run_goal") return null;

  if (!deps.getRunGoalState || !deps.commitRunGoal) {
    return JSON.stringify({
      success: false,
      error: "Run goal override is not available in this runtime."
    });
  }

  const state = deps.getRunGoalState();
  if (!state) {
    return JSON.stringify({
      success: false,
      error: "No active run — cannot change the run goal outside an agent turn."
    });
  }

  const reason = typeof args.reason === "string" ? args.reason.trim() : undefined;
  const verdict = evaluateRunGoalOverride({
    current: state.current,
    requested: args.goal,
    overrideCount: state.overrideCount
  });

  if (verdict.status === "reject") {
    return JSON.stringify({
      success: false,
      error: verdict.message,
      code: verdict.code,
      current_goal: state.current
    });
  }

  if (verdict.status === "noop") {
    return JSON.stringify({
      success: true,
      noop: true,
      goal: verdict.goal,
      message: `Run goal is already \`${verdict.goal}\`.`
    });
  }

  const previous = state.current;
  deps.commitRunGoal(verdict.goal, { ...(reason ? { reason } : {}) });
  return JSON.stringify({
    success: true,
    previous_goal: previous,
    goal: verdict.goal,
    posture: describeRunGoalPosture(verdict.goal)
  });
}
