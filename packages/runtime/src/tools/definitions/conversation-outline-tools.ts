import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";
/**
 * Conversation outline tools: chapter dividers and suggested side tasks. Both
 * only shape what the user sees (`agent/presentation/conversation-outline.ts`);
 * starting a side task is the user's click, never the model's.
 */
export const CONVERSATION_OUTLINE_TOOLS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "mark_chapter",
      description:
        "Mark the start of a new chapter when the work shifts to a clearly different phase (exploration done → implementation, " +
        "fix landed → verification, the user moves to a new topic). The user sees a divider and a table of contents. " +
        "Use sparingly — a few per long conversation, never for the first request.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "Short noun phrase, under 40 characters." },
          summary: { type: "string", description: "Optional one line on what this chapter covers." }
        },
        required: ["title"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "suggest_side_task",
      description:
        "Suggest a separate task for an out-of-scope issue you noticed (dead code, stale docs, missing tests, a bug elsewhere) " +
        "instead of fixing it now. The user sees a card and can start it as a new session with one click. " +
        "The new session cannot see this chat: make prompt self-contained (paths, context). Then continue your current work.",
      parameters: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: 'Imperative, under 60 characters, e.g. "Remove dead config option".'
          },
          summary: {
            type: "string",
            description: "One or two plain sentences: what you noticed and what the task does."
          },
          prompt: {
            type: "string",
            description: "Self-contained first message for the new session."
          }
        },
        required: ["title", "summary", "prompt"]
      }
    }
  }
];

export const CONVERSATION_OUTLINE_TOOLS_ICONS = toolIcons({
  read: ["mark_chapter"],
  write: ["suggest_side_task"]
});
