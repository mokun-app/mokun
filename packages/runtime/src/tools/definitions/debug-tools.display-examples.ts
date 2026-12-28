import type { ToolDisplayExamples } from "./tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  debug_program: {
    success: JSON.stringify({
      success: true,
      breakpoints: ["beds/plan.py:12"],
      state: "stopped",
      reason: "breakpoint",
      at: "beds/plan.py:12",
      locals: { rows: "4", spacing: "30" },
      stack: ["0 plan_bed beds/plan.py:12", "1 <module> beds/plan.py:20"]
    }),
    args: { action: "launch", program: "beds/plan.py" },
    shows: ["facts"],
    failure: JSON.stringify({ success: false, error: "beds/plan.py does not exist" })
  }
};
