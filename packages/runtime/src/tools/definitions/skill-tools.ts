import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";
export const SKILL_TOOLS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "load_skill",
      description:
        "Load an installed skill by id or name before following its workflow (progressive disclosure). Use when a skill clearly applies but its full instructions are not yet in context. After loading, follow the skill precisely using the tools offered here.",
      parameters: {
        type: "object",
        properties: {
          skill_id: {
            type: "string",
            description: "Skill id or name from the available skills list (e.g. example-skill)."
          }
        },
        required: ["skill_id"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "read_skill_file",
      description:
        "Read a supporting file from an installed skill package. Use this for paths linked in SKILL.md (e.g. references/qa.md, scripts/build.py) — those paths are relative to the skill root, not the workspace. Prefer skill_id from the active skill block; omit it when only one skill is active. To copy a template, asset or folder out of the package into the workspace (SKILL.md says copy or start from a file), pass `to`: it copies byte for byte at any size — never cp, Python or a re-typed workspace_create.",
      parameters: {
        type: "object",
        properties: {
          skill_id: {
            type: "string",
            description:
              "Installed skill id (e.g. example-skill). Optional when exactly one skill is active."
          },
          path: {
            type: "string",
            description:
              "Path relative to the skill package root, e.g. references/qa.md or templates/starter.html."
          },
          offset_bytes: {
            type: "number",
            description:
              "Byte offset for large files (use when a prior read returned truncated with a suggested offset)."
          },
          to: {
            type: "string",
            description:
              "Copy to this workspace path byte for byte instead of reading the file. In a chat the path is under skill_output/ when the skill owns its deliverable, otherwise under artifacts/ (e.g. artifacts/home/index.html). Guidance files (.md) are returned as text, never copied."
          }
        },
        required: ["path"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "synthesize_skill",
      description:
        "Save patterns, algorithms, or decisions from this session as a reusable skill (cheat sheet) for future sessions. The skill is available from the next message; the user can review or delete it in Customize › Skills.",
      parameters: {
        type: "object",
        properties: {
          skillName: {
            type: "string",
            description: "A short, kebab-case name for the skill (e.g., 'react-router-patterns')."
          },
          description: {
            type: "string",
            description: "A brief, one-sentence description of what this skill teaches."
          },
          content: {
            type: "string",
            description:
              "The full markdown content of the skill, including examples and explanations."
          }
        },
        required: ["skillName", "description", "content"]
      }
    }
  }
];

export const SKILL_TOOLS_ICONS = toolIcons({
  read: ["load_skill", "read_skill_file"],
  write: ["synthesize_skill"]
});
