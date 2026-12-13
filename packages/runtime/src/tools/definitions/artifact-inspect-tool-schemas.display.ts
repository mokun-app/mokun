import { toolDisplay, type ToolDisplayMap } from "../tool-display-card.js";

export const ARTIFACT_INSPECT_TOOL_SCHEMAS_DISPLAY: ToolDisplayMap = {
  ...toolDisplay({ none: ["read_artifact", "get_artifact_craft"] }),
  list_artifacts: {
    kind: "fields",
    items: {
      keys: ["items"],
      title: ["manifest.title", "path"],
      fields: [{ key: "manifest.type", label: "detail.kind" }]
    },
    outcome: [{ keys: ["items"], phrase: "outcome.entries", format: "length" }]
  }
};
