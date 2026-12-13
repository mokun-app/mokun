import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  notebook_edit: {
    success: JSON.stringify({ success: true, path: "analysis/beds.ipynb", applied: 2, cells: 14 }),
    shows: ["facts"],
    failure: JSON.stringify({
      success: false,
      error: "edit 2: cell 40 does not exist (nothing was written)",
      path: "analysis/beds.ipynb"
    })
  }
};
