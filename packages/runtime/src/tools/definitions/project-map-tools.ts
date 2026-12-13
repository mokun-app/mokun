import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";
export const PROJECT_MAP_TOOLS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "project_map",
      description:
        "Optional path ledger in `.mokun/project-map.json`, recorded from disk. Not a file create. How: {action} status|forbid|sync|check plus paths[]. The harness does not choose the stack. Intended files belong in the workplan, not here.",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["status", "forbid", "sync", "check"],
            description:
              "status: summary. forbid: discourage paths. sync: drop entries whose file left the disk. check: on-disk duplicate roles/paths."
          },
          paths: {
            type: "array",
            items: { type: "string" },
            description: "Relative paths for forbid."
          },
          package: {
            type: "string",
            description: "Monorepo package root (e.g. packages/web) for scoped paths."
          },
          note: {
            type: "string",
            description: "Optional note stored on forbidden entries."
          }
        },
        required: ["action"]
      }
    }
  }
];

export const PROJECT_MAP_TOOLS_ICONS = toolIcons({
  write: ["project_map"]
});
