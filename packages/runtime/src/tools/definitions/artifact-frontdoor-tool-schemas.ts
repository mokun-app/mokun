import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { ARTIFACT_ACTION_HANDLERS } from "../artifact/artifact-actions.js";
import { toolIcons } from "./tool-icons.js";

/**
 * The chat wire's one artifact tool. Its actions run the handlers of the legacy
 * tools, which stay as dispatch keys (`artifact-actions.ts`). Declared key order
 * is `action`, `path`, then the payload: an order-enforcing grammar writes them
 * in that order.
 */
export const ARTIFACT_FRONTDOOR_TOOL_SCHEMAS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "artifact",
      description:
        "Durable files under artifacts/ (HTML pages, Markdown, Office and PDF deliverables); `action` picks the operation. " +
        "create: a new compact artifact (roughly <=120 lines; for longer pages use workspace_create + workspace_append in chunks, local models truncate oversized calls); for a dashboard, tracker, planner or any designed page call get_artifact_craft first. " +
        "list: this chat's artifacts/ plus the project library (shared by every chat of the project; edit its files in place by library/<entry>/… or absolute path). " +
        "read: content, metadata, version history and QA results; use it before enhancing, editing, summarizing or converting. " +
        "update: intentional full rewrite only; keep the user's data schemas, localStorage keys, theme, responsiveness and accessibility unless asked to change them. " +
        "patch: exact string replacements for typos, icon fixes, copy, small HTML/CSS/JS repairs and post-QA fixes; prefer it over update. " +
        "validate: deterministic static QA without reading the file: HTML shell, viewport, responsive CSS, accessibility, duplicate IDs, malformed tags, overflow risks, dead placeholder controls; for .docx/.xlsx/.pptx/.pdf it re-opens the file and checks it against its spec; for an animation or 3D page it also checks the film. Run it after creating and before a repair. " +
        "A version snapshot is kept on every write. " +
        'ICONS: write <i class="ph ph-NAME" aria-hidden="true"></i> with a plain Phosphor name (house, users, chart-bar, calendar, map-pin …); misspelled names are resolved on save.',
      parameters: {
        type: "object" as const,
        properties: {
          action: {
            type: "string",
            enum: Object.keys(ARTIFACT_ACTION_HANDLERS),
            description: "create, list, read, update, patch or validate."
          },
          path: {
            type: "string",
            description:
              "Path under artifacts/ (or beginning with artifacts/; Office/PDF files may also be in the working folder). create: name it after the content, e.g. artifacts/fitness-dashboard/fitness-dashboard.html; without an extension Mokun infers it from the content, without a path it derives a folder from the title. list: optional, omit to list artifacts/ and the project library."
          },
          content: {
            type: "string",
            description: "create, update: the complete file contents."
          },
          mode: {
            type: "string",
            enum: ["auto", "summary", "full"],
            description:
              "read: default auto returns a compact summary of large HTML; full only when exact string patches need the whole file."
          },
          max_chars: {
            type: "integer",
            description: "read: characters returned in auto/summary mode (default 12000, capped)."
          },
          title: {
            type: "string",
            description: "create, update: human-readable artifact title for metadata."
          },
          template: {
            type: "string",
            description:
              "create, update: artifact category such as dashboard, report, form, calculator, presentation, landing-page, tool or generic."
          },
          pdf: {
            type: "boolean",
            description: "create: also write a PDF copy (<name>.pdf) printed from the page."
          },
          source_prompt: {
            type: "string",
            description: "create: short summary of the user request that produced the artifact."
          },
          change_summary: {
            type: "string",
            description: "update, patch: short summary of what changed, stored with the version."
          },
          replacements: {
            type: "array",
            description:
              "patch: one or more exact replacements; old_string must match the current artifact exactly.",
            items: {
              type: "object",
              properties: {
                old_string: { type: "string", description: "Exact text to replace." },
                new_string: { type: "string", description: "Replacement text." },
                replace_all: {
                  type: "boolean",
                  description: "Replace all occurrences instead of exactly one."
                }
              },
              required: ["old_string", "new_string"]
            }
          },
          at_seconds: {
            type: "array",
            items: { type: "number" },
            description:
              "validate: up to 8 times in seconds; the reply carries one image of the page at those moments."
          }
        },
        required: ["action"]
      }
    }
  }
];

export const ARTIFACT_FRONTDOOR_TOOL_SCHEMAS_ICONS = toolIcons({
  write: ["artifact"]
});
