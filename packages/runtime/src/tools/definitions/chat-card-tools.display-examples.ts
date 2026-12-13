import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  show_places: {
    success: JSON.stringify({
      success: true,
      places: ["Cafe Example", "Harbor Museum"],
      note: "Shown to the user as a map card."
    }),
    shows: [],
    failure: JSON.stringify({
      success: false,
      error: "show_places requires at least one place with a name."
    })
  },
  suggest_followups: {
    success: JSON.stringify({ success: true, note: "Shown to the user as follow-up chips." }),
    shows: [],
    failure: JSON.stringify({
      success: false,
      error: "suggest_followups requires at least one non-empty suggestion."
    })
  }
};
