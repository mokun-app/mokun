import type { ToolDisplayMap } from "../tool-display-card.js";

export const SESSION_MESSAGE_TOOLS_DISPLAY: ToolDisplayMap = {
  list_sessions: {
    kind: "fields",
    items: {
      keys: ["sessions"],
      title: ["title"],
      fields: [
        { key: "status", label: "detail.status" },
        { key: "lastRequest", label: "detail.summary" }
      ]
    },
    outcome: [{ keys: ["sessions"], phrase: "outcome.entries", format: "length" }]
  },
  read_session: {
    kind: "fields",
    facts: [
      { keys: ["title"], label: "detail.title" },
      { keys: ["status"], label: "detail.status" }
    ],
    text: ["transcript"]
  },
  send_session_message: {
    kind: "fields",
    facts: [
      { keys: ["title"], label: "detail.target" },
      { keys: ["status"], label: "detail.status" }
    ]
  },
  // One card for every action: a listing fills `items`, a read `text`, a send the facts.
  session: {
    kind: "fields",
    facts: [
      { keys: ["title"], label: "detail.title" },
      { keys: ["status"], label: "detail.status" }
    ],
    items: {
      keys: ["sessions"],
      title: ["title"],
      fields: [
        { key: "status", label: "detail.status" },
        { key: "lastRequest", label: "detail.summary" }
      ]
    },
    text: ["transcript"],
    outcome: [{ keys: ["sessions"], phrase: "outcome.entries", format: "length" }]
  }
};
