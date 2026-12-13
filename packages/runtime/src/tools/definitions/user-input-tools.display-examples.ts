import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  request_user_input: {
    success: JSON.stringify({
      success: true,
      answers: [{ step_id: "format", answer: "PDF", option_id: "pdf" }],
      answer: "PDF",
      option_id: "pdf"
    }),
    shows: [],
    failure: JSON.stringify({
      success: false,
      cancelled: true,
      message: "The user input request was cancelled."
    })
  }
};
