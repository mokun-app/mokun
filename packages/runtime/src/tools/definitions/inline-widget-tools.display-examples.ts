import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  create_inline_widget: {
    success: JSON.stringify({
      success: true,
      message: "Inline widget ready: Packing list",
      inlineWidget: { kind: "checklist", title: "Packing list", items: [{ text: "Passport" }] }
    }),
    shows: [],
    failure: JSON.stringify({
      success: false,
      retryable: true,
      error: "checklist rejected: it needs items[] — none were passed."
    })
  }
};
