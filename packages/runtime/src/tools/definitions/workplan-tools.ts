import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";
/**
 * Unified planning surface. One tool covers both coarse step tracking and
 * slice replanning.
 */
export const WORKPLAN_TOOLS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "workplan",
      description:
        "Unified planning frontdoor. Use the workplan scope for this conversation's durable steps/slices, or the project-layout scope for its ledger. No second storage. Workplan actions: status|add_step|start_step|complete_step|cancel_step|replan|insert_slice|set_active|plan (a fresh plan for a new request: steps[] and/or slices[] supersede the current plan; amend one with add_step/replan). Use exact step_id from status.",
      parameters: {
        type: "object",
        properties: {
          scope: {
            type: "string",
            enum: ["workplan", "project_map"],
            description:
              "Planning scope: durable workplan (default) or the project-layout ledger. Each scope uses its canonical existing store."
          },
          action: {
            type: "string",
            enum: [
              "status",
              "add_step",
              "start_step",
              "complete_step",
              "cancel_step",
              "replan",
              "insert_slice",
              "set_active",
              "plan",
              "forbid",
              "sync",
              "check"
            ],
            description:
              "For the workplan scope: one workplan action. For the project-layout scope use status|forbid|sync|check."
          },
          step_id: {
            type: "string",
            description:
              "Exact step id from workplan status valid_step_ids (required string). Do not invent synonyms from the title."
          },
          title: { type: "string", description: "Single step title when adding a step." },
          phase: {
            type: "string",
            description: "Optional phase label (foundation, verify, polish, …)."
          },
          steps: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                title: { type: "string" },
                phase: { type: "string" }
              },
              required: ["id", "title"]
            },
            description: "Batch add coarse steps (action add_step)."
          },
          reason: {
            type: "string",
            description: "Why the plan changed (blocker, wrong assumptions, new dependency)."
          },
          index: {
            type: "number",
            description: "Insert position for insert_slice (default: after active slice)."
          },
          active_index: {
            type: "number",
            description: "Active slice index for replan/set_active."
          },
          slice: {
            type: "object",
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              allowed_patterns: {
                type: "array",
                items: { type: "string" },
                description:
                  'Optional path globs for this slice (hints for the active step), e.g. ["src/**"], ["crates/engine/**"], ["*"]. Not feature names — out-of-glob writes are noted in a steer, not blocked.'
              },
              acceptance_checks: { type: "array", items: { type: "string" } },
              required_harness_checks: { type: "array", items: { type: "string" } }
            },
            required: ["id", "title"]
          },
          slices: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                title: { type: "string" },
                allowed_patterns: {
                  type: "array",
                  items: { type: "string" },
                  description:
                    'Optional path globs for this slice (hints for the active step), e.g. ["src/**"], ["crates/engine/**"], ["*"]. Not feature names — out-of-glob writes are noted in a steer, not blocked.'
                },
                acceptance_checks: { type: "array", items: { type: "string" } },
                required_harness_checks: { type: "array", items: { type: "string" } }
              },
              required: ["id", "title"]
            },
            description: "Full replacement slice list for replan."
          },
          paths: {
            type: "array",
            items: { type: "string" },
            description: "Paths for the project-layout ledger scope."
          },
          package: { type: "string", description: "Project-map package root." },
          note: { type: "string", description: "Project-map note." }
        },
        required: []
      }
    }
  }
];

export const WORKPLAN_TOOLS_ICONS = toolIcons({
  write: ["workplan"]
});
