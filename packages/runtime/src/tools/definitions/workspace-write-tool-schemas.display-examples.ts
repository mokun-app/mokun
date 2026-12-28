import type { ToolDisplayExamples } from "./tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  workspace_create: {
    success: JSON.stringify({
      success: true,
      path: "beds/peppers.md",
      bytes: 120,
      warning: "The file ends without a newline."
    }),
    shows: ["facts"],
    failure: JSON.stringify({ success: false, error: "beds/peppers.md already exists." })
  },
  workspace_append: {
    success: JSON.stringify({
      success: true,
      path: "beds/peppers.md",
      bytes: 40,
      structure_issues: ["unclosed heading marker"]
    }),
    shows: ["facts"],
    failure: JSON.stringify({ success: false, error: "append needs content or a from file" })
  },
  workspace_replace: {
    success: JSON.stringify({
      success: true,
      path: "beds/peppers.md",
      additions: 1,
      deletions: 1,
      warning: "Matched after normalising whitespace.",
      edits_requested: 1,
      edits_applied: 1
    }),
    shows: ["facts"],
    failure: JSON.stringify({
      success: false,
      error: "old_string not found in beds/peppers.md",
      edits_requested: 1,
      edits_applied: 0
    })
  },
  workspace_edit_anchored: {
    success: JSON.stringify({
      success: true,
      results: [{ path: "beds/peppers.md", success: true, applied: 1 }]
    }),
    shows: ["checks"],
    failure: JSON.stringify({
      success: false,
      results: [{ path: "beds/peppers.md", success: false, error: "Anchor 7#K4 no longer matches" }]
    })
  },
  workspace_delete: {
    success: JSON.stringify({
      success: true,
      deleted: ["beds/old.md", "beds/draft.md"],
      note: "Deletions are checkpointed — Restore checkpoint puts these files back."
    }),
    shows: ["facts"],
    failure: JSON.stringify({
      success: false,
      deleted: [],
      errors: [{ path: "beds/locked.md", error: "permission denied" }]
    })
  },
  workspace_move: {
    success: JSON.stringify({
      success: true,
      from: "beds/old.md",
      to: "archive/old.md",
      imports: "Updated in 1 file(s): beds/index.ts.",
      writtenPaths: ["beds/old.md", "archive/old.md", "beds/index.ts"],
      note: "This move is checkpointed — Restore checkpoint puts these files back."
    }),
    shows: ["facts"],
    failure: JSON.stringify({ success: false, error: "source not found: beds/old.md" })
  }
};
