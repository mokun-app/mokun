import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  mark_chapter: {
    success: JSON.stringify({ success: true, chapter: "Budget review" }),
    shows: [],
    failure: JSON.stringify({ success: false, error: "mark_chapter requires a title." })
  },
  suggest_side_task: {
    success: JSON.stringify({
      success: true,
      suggested: "Check the vendor invoice",
      note: "Shown to the user as a card they can start as a new session."
    }),
    shows: [],
    failure: JSON.stringify({
      success: false,
      error: "suggest_side_task requires title and a self-contained prompt."
    })
  }
};
