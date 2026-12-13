import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";
/**
 * Structured escape from a misclassified run goal.
 *
 * Bootstrap detection (the snapshot's run goal) is a default. When the request is
 * actually an audit/review/explain but landed on `change` — or the reverse —
 * the model calls this once; the override applies directly.
 */
export const RUN_GOAL_TOOLS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "request_run_goal",
      description:
        "Reclassify what this submit terminates in when the bootstrap guess is wrong. " +
        "`investigate` = answer/findings list, longer browse, no required write. " +
        "`change` = edit the workspace. Use when the user asked for a review/audit/explanation " +
        "but the harness is demanding edits (or the reverse). At most once per submit; " +
        "Prefer this over ignoring an unreachable write exit.",
      parameters: {
        type: "object",
        properties: {
          goal: {
            type: "string",
            enum: ["investigate", "change"],
            description: "investigate = deliver findings/answer; change = edit files then verify."
          },
          reason: {
            type: "string",
            description:
              "One short sentence why the bootstrap classification is wrong for this request."
          }
        },
        required: ["goal"]
      }
    }
  }
];

export const RUN_GOAL_TOOLS_ICONS = toolIcons({
  write: ["request_run_goal"]
});
