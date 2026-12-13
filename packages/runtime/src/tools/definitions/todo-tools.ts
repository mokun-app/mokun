import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";
export const TODO_TOOLS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "update_todo_list",
      description: [
        "Session task tracker. Pass todos: [{ content, status, id? }].",
        "Statuses: pending | in_progress | completed | cancelled (done→completed, active→in_progress).",
        "merge: true patches matching items by id or content and keeps the rest — send only the items that changed.",
        "merge: false replaces the whole list. Omitted merge still patches when every item matches an existing id/content.",
        "First write: send the full plan. Later: merge the status change in the same response as the work, not as its own turn.",
        "kind is optional (work | verify_project | verify_runtime) and usually omitted — Mokun evidence owns Done/verify, not this list."
      ].join(" "),
      parameters: {
        type: "object" as const,
        properties: {
          todos: {
            type: "array",
            description:
              "Todo items to write. Full list on first create; changed items only when merge is true.",
            items: {
              type: "object",
              properties: {
                id: {
                  type: "string",
                  description: "Stable id from a previous result; omit to match by content or mint."
                },
                content: {
                  type: "string",
                  description: "Step text. Optional on id-only status patches."
                },
                status: {
                  type: "string",
                  description: "pending | in_progress | completed | cancelled"
                },
                kind: {
                  type: "string",
                  description: "Optional. work | verify_project | verify_runtime (default work)."
                }
              },
              required: ["status"]
            }
          },
          merge: {
            type: "boolean",
            description:
              "If true, update matching todos and keep the rest. If false, replace the list. Default: patch when every incoming item already exists."
          }
        },
        required: ["todos"]
      }
    }
  }
];

export const TODO_TOOLS_ICONS = toolIcons({
  write: ["update_todo_list"]
});
