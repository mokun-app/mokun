import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  workplan: {
    success: JSON.stringify({
      ok: true,
      valid_step_ids: ["s1", "s2", "s3"],
      active_step_id: "s2",
      steps: { ok: true, active: true, progress: "1/3" },
      slices: { ok: true, active: false, message: "No slice plan yet." }
    }),
    args: { action: "status" },
    shows: ["facts"],
    failure: JSON.stringify({ ok: false, error: "Unknown step id s9." })
  }
};
