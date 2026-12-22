import { DEFAULT_RECALL_MIN_CONFIDENCE } from "../../memory/types.js";
import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";
export const MEMORY_TOOLS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "extract_memory",
      description:
        "Save durable PROJECT facts, decisions, conventions, paths/versions, or stable user preferences to persistent memory. " +
        "Every memory belongs to THIS workspace only; category `preference` is for stable user preferences that hold in this workspace. " +
        "Do NOT use for agent behaviour/process lessons, the language to answer in (it follows the user's message), or standing project rules (they belong in the project's instructions, not in memory). " +
        "Pass every memory in the `memories` array — when saving 2+, ALL of them in ONE call; " +
        "never spread saves across multiple extract_memory calls.",
      parameters: {
        type: "object",
        properties: {
          memories: {
            type: "array",
            description: "All memories to save in this call (one item for a single memory).",
            items: {
              type: "object",
              properties: {
                category: {
                  type: "string",
                  enum: [
                    "project-structure",
                    "decision",
                    "convention",
                    "fact",
                    "context",
                    "preference"
                  ]
                },
                topic: { type: "string", description: "Short descriptive label" },
                content: { type: "string", description: "The actual memory content" },
                confidence: { type: "number", minimum: 0.0, maximum: 1.0 },
                tags: { type: "array", items: { type: "string" } },
                since: {
                  type: "string",
                  description: "YYYY-MM-DD the fact began to hold, only when the user gave a date"
                }
              },
              required: ["category", "topic", "content"]
            }
          }
          // The single-memory form (top-level category/topic/content/…) is read
          // host-side only (memory-tool-handlers.ts); the wire offers one shape.
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "recall_memories",
      description:
        "Search and retrieve stored memories from previous sessions. A memory that replaced an earlier one shows it under `replaced`. Any topic of the project knowledge index can be recalled by its name.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search term to find relevant memories" },
          category: {
            type: "string",
            enum: ["project-structure", "decision", "convention", "fact", "context", "preference"]
          },
          maxResults: { type: "number", minimum: 1, maximum: 50, default: 10 },
          minConfidence: {
            type: "number",
            minimum: 0.0,
            maximum: 1.0,
            default: DEFAULT_RECALL_MIN_CONFIDENCE
          },
          asOf: {
            type: "string",
            description: "YYYY-MM-DD: recall what held on that day, replaced memories included"
          }
        }
      }
    }
  }
];

export const MEMORY_TOOLS_ICONS = toolIcons({
  memory: ["extract_memory", "recall_memories"]
});
