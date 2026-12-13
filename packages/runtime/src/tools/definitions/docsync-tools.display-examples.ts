import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  search_docs: {
    success: JSON.stringify({
      success: true,
      query: "raised bed drainage",
      results: [
        {
          tech: "gardenkit@2.1",
          section: "Drainage",
          url: "https://docs.garden.example/gardenkit/drainage",
          trust: "official",
          content: "Fill the bottom layer with coarse gravel."
        }
      ]
    }),
    args: { query: "raised bed drainage" },
    shows: ["list"],
    outcome: "1 result",
    failure: JSON.stringify({
      success: false,
      error: "Local docs are not synced. Suggest the user runs /docsync."
    })
  }
};
