import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";
/** Minimal model-facing frontdoor over the existing CheckpointManager owner. */
export const CHECKPOINT_TOOL_SCHEMAS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "workspace_revert",
      description:
        "Revert agent-owned writes from the active submit checkpoint. Conflict-checks current bytes and changes nothing if a user or external process edited any requested path. Use scope=last_transaction for every path written by the last tool call, scope=current_submit for this submit, or scope=checkpoint with the active checkpoint_id. This is not Git reset and cannot access older or arbitrary snapshots.",
      parameters: {
        type: "object",
        properties: {
          scope: {
            type: "string",
            enum: ["last_transaction", "current_submit", "checkpoint"]
          },
          checkpoint_id: {
            type: "string",
            description: "Required with scope=checkpoint; must be the active submit checkpoint id."
          },
          paths: {
            type: "array",
            items: { type: "string" },
            description: "Optional subset of agent-owned paths for current_submit/checkpoint."
          },
          cause: {
            type: "string",
            description: "Short reason for reverting, recorded in the result audit."
          }
        },
        required: ["scope", "cause"]
      }
    }
  }
];

export const CHECKPOINT_TOOL_SCHEMAS_ICONS = toolIcons({
  write: ["workspace_revert"]
});
