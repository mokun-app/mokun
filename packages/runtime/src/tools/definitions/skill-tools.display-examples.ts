import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  load_skill: {
    success: JSON.stringify({
      success: true,
      skillId: "example-writer",
      skillName: "Example writer",
      sourceDir: "/skills/example-writer",
      message: 'Loaded skill "Example writer".'
    }),
    shows: [],
    failure: JSON.stringify({
      success: false,
      message: 'Skill "Example writer" is not available in chat mode.'
    })
  },
  read_skill_file: {
    success: "# Example writer\n\nWrite short, clear paragraphs.",
    args: { path: "references/style.md" },
    shows: ["output"],
    failure: JSON.stringify({
      success: false,
      error: "No skill is active for this turn. Load a skill first."
    })
  },
  synthesize_skill: {
    success: JSON.stringify({
      success: true,
      skillId: "release-notes",
      message: 'Saved skill "release-notes". It is available from the next message.'
    }),
    shows: ["facts"],
    failure: "Failed to synthesize skill: a description is required."
  }
};
