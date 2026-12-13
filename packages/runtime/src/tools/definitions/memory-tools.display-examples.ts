import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  extract_memory: {
    success: JSON.stringify({
      success: true,
      savedCount: 2,
      results: [
        { success: true, id: "mem-0001", topic: "release-day" },
        { success: true, id: "mem-0002", topic: "preferred-editor", confirmedExisting: true }
      ]
    }),
    shows: ["facts", "list"],
    failure: JSON.stringify({
      success: false,
      savedCount: 0,
      error: "No valid memories in batch — each item needs topic and content."
    })
  },
  recall_memories: {
    success: JSON.stringify({
      success: true,
      totalCount: 1,
      memories: [
        {
          id: "mem-0001",
          category: "convention",
          topic: "release-day",
          content: "Releases of the Example app ship on Thursdays.",
          confidence: 0.8,
          source: "agent-tool",
          tags: ["release"],
          recordedAt: "2026-01-12"
        }
      ]
    }),
    shows: ["facts", "list"],
    outcome: "1 result",
    failure: JSON.stringify({
      success: false,
      totalCount: 0,
      error: "Memory service not initialized"
    })
  }
};
