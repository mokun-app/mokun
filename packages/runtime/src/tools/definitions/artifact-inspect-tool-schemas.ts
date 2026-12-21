import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";
export const ARTIFACT_INSPECT_TOOL_SCHEMAS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "list_artifacts",
      description:
        "List this chat's artifacts/ plus, when the project has promoted artifacts, the project library (shared by every chat of the project; edit those in place by their absolute path or library/<entry>/…). Use this when the user asks what artifacts exist or wants to edit an existing artifact.",
      parameters: {
        type: "object" as const,
        properties: {
          path: {
            type: "string",
            description:
              "Optional path under artifacts/ or library/. Omit to list artifacts/ and the project library."
          }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "read_artifact",
      description:
        "Read an artifact file from artifacts/. Returns content plus metadata, version history, and QA results when available. Use this before enhancing, editing, summarizing, or converting an artifact.",
      parameters: {
        type: "object" as const,
        properties: {
          path: {
            type: "string",
            description:
              "Path under artifacts/, or a project library file (library/<entry>/… or its absolute path)."
          },
          mode: {
            type: "string",
            enum: ["auto", "summary", "full"],
            description:
              "Read mode. Default auto returns a compact summary for large HTML artifacts to avoid prompt bloat; use full only when exact string patches require the complete file."
          },
          max_chars: {
            type: "integer",
            description:
              "Maximum characters returned in auto/summary mode. Default 12000, capped by the runtime."
          }
        },
        required: ["path"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "get_artifact_craft",
      description:
        "Return the craft guide for what you are about to build; call it before a non-trivial page, deck, document, dashboard or other designed output. Pass `medium`: deck, document, website, app_mockup, research, resume, html_email, animation, object_3d, color_type, wireframe, dashboard, blank. Choose from what will exist when you are done and how it is used (presented slide by slide, an app screen, a page to scroll, a page to print or read, a chart-led overview, an email, a moving piece, boxes and arrows), not from single words in the brief; state the choice in one line, and ask one short question only if two media fit equally and the choice changes the result. A medium with a design skill returns that skill (instructions, files, templates, page marker); otherwise the family's abstract craft doctrine (dashboard, planner, tracker, whiteboard, html_presentation, interactive_page, print_page, document for Word, edit_ops for op signatures of editing an existing Office file or PDF), never an HTML template. Calling again returns the same guide. Omit medium or pass list to list families.",
      parameters: {
        type: "object" as const,
        properties: {
          medium: {
            type: "string",
            description: "Design medium, as listed above. Pass list or omit to list families."
          },
          family: {
            type: "string",
            description:
              "Craft family when no medium fits; a dashboard, tracker or planner page is family dashboard, tracker or planner. Aliases: presentation, slides, analytics, itinerary, workbench, landing, word, docx."
          }
        }
      }
    }
  }
];

export const ARTIFACT_INSPECT_TOOL_SCHEMAS_ICONS = toolIcons({
  read: ["list_artifacts", "read_artifact", "get_artifact_craft"]
});
