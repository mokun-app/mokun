import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  request_run_goal: {
    success: JSON.stringify({
      success: true,
      previous_goal: "until_done",
      goal: "investigate",
      posture: "This request terminates in an answer/findings list — not a workspace write."
    }),
    shows: [],
    failure: JSON.stringify({
      success: false,
      code: "override_exhausted",
      current_goal: "investigate",
      error: "Run goal was already switched once this submit."
    })
  }
};
