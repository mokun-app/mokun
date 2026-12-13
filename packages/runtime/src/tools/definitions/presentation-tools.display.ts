import type { ToolDisplayMap } from "../tool-display-card.js";

export const PRESENTATION_TOOLS_DISPLAY: ToolDisplayMap = {
  create_presentation: {
    kind: "fields",
    facts: [{ keys: ["slideCount", "mutate.total"], label: "detail.slides", format: "count" }],
    text: ["warning"]
  }
};
