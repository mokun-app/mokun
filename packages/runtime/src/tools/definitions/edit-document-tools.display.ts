import type { ToolDisplayMap } from "../tool-display-card.js";

export const EDIT_DOCUMENT_TOOLS_DISPLAY: ToolDisplayMap = {
  edit_document: {
    kind: "fields",
    facts: [{ keys: ["note"], label: "detail.note" }],
    // The operations that did not apply are what a person acts on; the changes are the text.
    items: {
      keys: ["failed"],
      title: ["reason"],
      fields: [{ key: "op", label: "detail.kind" }]
    },
    text: ["changes"]
  }
};
