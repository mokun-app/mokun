import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";
export const ARTIFACT_MANAGE_TOOL_SCHEMAS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "update_artifact",
      description:
        "Replace an existing artifact under artifacts/. Use this for intentional full artifact rewrites only. For typos, icon fixes, copy edits, small HTML/CSS/JS repairs, and post-QA fixes, use patch_artifact instead so the model does not regenerate a whole dashboard. Preserve existing user data schemas, localStorage keys, theme behavior, responsive behavior, and accessibility unless the user asks to change them. A version snapshot is kept automatically.",
      parameters: {
        type: "object" as const,
        properties: {
          path: {
            type: "string",
            description:
              "Path under artifacts/ (or a relative path beginning with artifacts/); Office/PDF deliverables may also be in the working folder."
          },
          content: { type: "string", description: "Complete updated artifact contents." },
          title: {
            type: "string",
            description: "Optional updated human-readable artifact title for metadata."
          },
          template: {
            type: "string",
            description: "Optional updated artifact template/category."
          },
          change_summary: {
            type: "string",
            description:
              "Short summary of what changed, stored with artifact metadata/version history."
          }
        },
        required: ["path", "content"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "patch_artifact",
      description:
        "Apply narrow string replacements to an existing artifact under artifacts/. Prefer this over update_artifact for small repairs after read_artifact or validate_artifact: typos, malformed tags, labels, CSS tweaks, and one-section patches. A version snapshot is kept automatically.",
      parameters: {
        type: "object" as const,
        properties: {
          path: {
            type: "string",
            description: "Path under artifacts/, or a relative path beginning with artifacts/."
          },
          replacements: {
            type: "array",
            description:
              "One or more exact replacements. old_string must match the current artifact exactly.",
            items: {
              type: "object",
              properties: {
                old_string: { type: "string", description: "Exact text to replace." },
                new_string: { type: "string", description: "Replacement text." },
                replace_all: {
                  type: "boolean",
                  description: "Replace all occurrences instead of exactly one occurrence."
                }
              },
              required: ["old_string", "new_string"]
            }
          },
          change_summary: {
            type: "string",
            description:
              "Short summary of what changed, stored with artifact metadata/version history."
          }
        },
        required: ["path", "replacements"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "validate_artifact",
      description:
        'Run deterministic static QA on an artifact without asking the model to read or rewrite the whole file. For HTML pages this checks shell, viewport, emoji used as icons, localStorage when the page takes input, responsive CSS, accessibility, reduced motion, duplicate IDs, malformed closing tags, horizontal-overflow risks, and dead placeholder controls such as href="#" nav links. For .docx/.xlsx/.pptx/.pdf deliverables (artifacts or the working folder) it re-opens the file and checks it against its spec: missing tables/pictures/charts/slides, formulas without cached values, empty slides/pages. Use after creating an artifact or Office file and before a repair. For an animation or 3D page it also checks the film (empty first frame, frozen stretches, text cut off or overlapping, a picture that differs after scrubbing back, layout properties animated, clock/random in the source); at_seconds attaches one labelled contact sheet.',
      parameters: {
        type: "object" as const,
        properties: {
          path: {
            type: "string",
            description: "Path under artifacts/, or a relative path beginning with artifacts/."
          },
          at_seconds: {
            type: "array",
            items: { type: "number" },
            description:
              "Up to 8 times in seconds: the reply carries one image of the page at those moments."
          }
        },
        required: ["path"]
      }
    }
  }
];

export const ARTIFACT_MANAGE_TOOL_SCHEMAS_ICONS = toolIcons({
  search: ["validate_artifact"],
  write: ["update_artifact", "patch_artifact"]
});
