import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  git: {
    success: JSON.stringify({
      success: true,
      currentBranch: "main",
      staged: ["beds/peppers.md", "beds/herbs.md"],
      unstaged: ["plans/spring.md"],
      untracked: ["notes/scratch.md"]
    }),
    args: { action: "status" },
    shows: ["facts", "list"],
    failure: JSON.stringify({ success: false, error: "Git status failed: not a git repository" })
  }
};
