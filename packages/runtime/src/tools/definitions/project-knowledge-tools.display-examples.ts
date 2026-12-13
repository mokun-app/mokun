import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  search_project_knowledge: {
    success: JSON.stringify({
      success: true,
      query: "budget",
      level: "chunks",
      results: [
        {
          source: "S1",
          path: "/work/example/notes/budget.md",
          title: "Budget notes",
          chunkIndex: 0,
          score: 0.82,
          text: "The yearly budget of the Example team is split in four quarters."
        }
      ]
    }),
    args: { query: "budget" },
    shows: ["list"],
    outcome: "1 result",
    failure: JSON.stringify({ success: false, error: "Project knowledge index is not available." })
  }
};
