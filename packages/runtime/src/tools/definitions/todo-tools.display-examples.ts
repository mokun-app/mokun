import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  update_todo_list: {
    success: JSON.stringify({
      success: true,
      todos: [{ id: "1", content: "Write the intro", status: "in_progress" }]
    }),
    shows: []
  }
};
