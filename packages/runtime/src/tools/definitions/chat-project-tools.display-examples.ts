import type { ToolDisplayExamples } from "../tool-display-examples.js";

const NOT_A_PROJECT = JSON.stringify({
  success: false,
  error: "This workspace is not a chat project (no project manifest)."
});

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  list_project_chats: {
    success: JSON.stringify({
      success: true,
      chats: [
        {
          id: "chat-0001",
          title: "Plan the launch",
          updatedAt: 1_760_000_000_000,
          messageCount: 12,
          preview: "We settled on a Thursday launch."
        }
      ],
      note: "The active chat is excluded."
    }),
    shows: ["list"],
    outcome: "1 entry",
    failure: JSON.stringify({
      success: false,
      error: "Sibling chat history is available only inside a dedicated chat project."
    })
  },
  read_project_chat: {
    success: JSON.stringify({
      success: true,
      chat: {
        id: "chat-0001",
        title: "Plan the launch",
        updatedAt: 1_760_000_000_000,
        messages: [
          { role: "user", text: "When do we launch?", createdAt: 1_759_999_000_000 },
          { role: "assistant", text: "Thursday works best.", createdAt: 1_759_999_500_000 }
        ],
        truncated: false
      }
    }),
    shows: ["facts", "list"],
    failure: JSON.stringify({
      success: false,
      error: "Chat not found, not in this project, or it is the active chat."
    })
  },
  list_project_documents: {
    success: JSON.stringify({
      success: true,
      project: "Example launch",
      instructions: "",
      documents: [{ name: "Brief.pdf", storedPath: "library/files/Brief.pdf", sizeBytes: 20480 }],
      readOnlyPaths: []
    }),
    shows: ["facts", "list"],
    outcome: "1 entry",
    failure: NOT_A_PROJECT
  },
  save_project_document: {
    success: JSON.stringify({
      success: true,
      path: "library/files/Brief.pdf",
      writtenPaths: ["library/files/Brief.pdf"],
      message: 'Added "Brief.pdf" to the project files.'
    }),
    shows: ["facts"],
    failure: NOT_A_PROJECT
  },
  update_project_instructions: {
    success: JSON.stringify({
      success: true,
      message: "Project instructions updated."
    }),
    shows: [],
    failure: NOT_A_PROJECT
  }
};
