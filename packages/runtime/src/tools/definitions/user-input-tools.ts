import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";
export const USER_INPUT_TOOLS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "request_user_input",
      description:
        "Pause the run once and ask the user blocking decision(s). Put each decision in the `questions` array (one item for a single decision): the UI asks them one after another in the same pause, then returns all answers together — you do not re-run between steps. Set `kind` per step: `choice` (2–4 options), `text` (typed answer), `treeSelect` (nested `tree`), `fileSelect` (workspace-relative paths), or `form` (`fields[]`). Missing kind defaults to choice when options exist, else text. Each question string must be ONE decision. Never pack a numbered questionnaire into a single question string. Use only when choices are impossible to infer safely, irreversible, destructive, security-sensitive, or product-directional. Do not ask in prose. For reversible choices, assume and continue.",
      parameters: {
        type: "object",
        properties: {
          questions: {
            type: "array",
            description:
              "Ordered decisions for one pause (max 6). UI shows them sequentially; tool result includes all answers.",
            items: {
              type: "object",
              properties: {
                id: {
                  type: "string",
                  description: "Stable id for this step, e.g. route or deck_type."
                },
                kind: {
                  type: "string",
                  enum: ["choice", "text", "treeSelect", "fileSelect", "form"],
                  description:
                    "Optional: omitted, it follows the content (tree, fields, options, else text). Name fileSelect."
                },
                question: {
                  type: "string",
                  description: "One concise decision question for this step."
                },
                options: {
                  type: "array",
                  description: "2–4 fixed choices for choice steps.",
                  items: {
                    type: "object",
                    properties: {
                      id: { type: "string", description: "Machine-readable choice id." },
                      label: { type: "string", description: "Short user-facing label." },
                      description: {
                        type: "string",
                        description: "One sentence describing impact or tradeoff."
                      }
                    },
                    required: ["label"]
                  }
                },
                tree: {
                  type: "array",
                  description: "Nested nodes for treeSelect (name, optional value, children)."
                },
                fields: {
                  type: "array",
                  description: "Form fields for form kind (id, kind text|choice, label, options)."
                },
                allow_files: {
                  type: "boolean",
                  description: "fileSelect: allow files (default true)."
                },
                allow_directories: {
                  type: "boolean",
                  description: "fileSelect: allow directories (default false)."
                },
                multi_select: {
                  type: "boolean",
                  description:
                    "choice: let the user tick several options (answer lists all selected)."
                },
                allow_freeform: {
                  type: "boolean",
                  description:
                    "Typed answer next to the options; on by default for choice steps, false to hide it."
                },
                placeholder: {
                  type: "string",
                  description: "Placeholder for freeform on this step."
                },
                reason: {
                  type: "string",
                  description: "Why this step blocks progress."
                }
              },
              required: ["question"]
            }
          },
          reason: {
            type: "string",
            description: "Default reason for every step in questions[] that names none."
          }
        }
      }
    }
  }
];

export const USER_INPUT_TOOLS_ICONS = toolIcons({
  write: ["request_user_input"]
});
