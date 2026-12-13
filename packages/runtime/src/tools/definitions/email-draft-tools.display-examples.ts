import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  draft_email: {
    success: JSON.stringify({
      success: true,
      note: "The user sees this as an editable e-mail card."
    }),
    shows: [],
    failure: JSON.stringify({
      success: false,
      error: "draft_email requires a subject or a body."
    })
  }
};
