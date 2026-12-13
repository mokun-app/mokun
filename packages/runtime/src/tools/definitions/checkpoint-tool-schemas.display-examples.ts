import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  workspace_revert: {
    success: JSON.stringify({
      success: true,
      runId: "run-1",
      cause: "the edit broke the build",
      remainingFiles: 0,
      attemptsRemaining: 2,
      restored: ["src/garden.ts"],
      deleted: ["src/scratch.ts"],
      writtenPaths: ["src/garden.ts", "src/scratch.ts"],
      conflicts: []
    }),
    shows: ["facts"],
    failure: JSON.stringify({
      success: false,
      runId: "run-1",
      cause: "the edit broke the build",
      restored: [],
      deleted: [],
      conflicts: ["src/garden.ts"],
      error: "src/garden.ts changed since the checkpoint; nothing was reverted."
    })
  }
};
