import { toolDisplay, type ToolDisplayMap } from "../tool-display-card.js";

export const SKILL_TOOLS_DISPLAY: ToolDisplayMap = {
  ...toolDisplay({ none: ["load_skill"], text: ["read_skill_file"] }),
  synthesize_skill: {
    kind: "fields",
    facts: [
      { keys: ["skillId"], label: "detail.name" },
      { keys: ["message"], label: "detail.note" }
    ]
  }
};
