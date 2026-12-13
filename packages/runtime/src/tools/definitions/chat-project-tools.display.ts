import { toolDisplay, type ToolDisplayMap } from "../tool-display-card.js";

export const CHAT_PROJECT_TOOLS_DISPLAY: ToolDisplayMap = {
  ...toolDisplay({ none: ["update_project_instructions"] }),
  list_project_chats: {
    kind: "fields",
    items: {
      keys: ["chats"],
      title: ["title"],
      fields: [
        { key: "messageCount", label: "detail.count" },
        { key: "preview", label: "detail.summary" }
      ]
    },
    outcome: [{ keys: ["chats"], phrase: "outcome.entries", format: "length" }]
  },
  read_project_chat: {
    kind: "fields",
    facts: [{ keys: ["chat.title"], label: "detail.title" }],
    items: {
      keys: ["chat.messages"],
      title: ["text"],
      fields: [{ key: "role", label: "detail.kind" }]
    }
  },
  list_project_documents: {
    kind: "fields",
    facts: [{ keys: ["project"], label: "detail.name" }],
    items: {
      keys: ["documents"],
      title: ["name"],
      fields: [{ key: "storedPath", label: "detail.path" }]
    },
    outcome: [{ keys: ["documents"], phrase: "outcome.entries", format: "length" }]
  },
  save_project_document: {
    kind: "fields",
    facts: [{ keys: ["path"], label: "detail.path" }]
  }
};
