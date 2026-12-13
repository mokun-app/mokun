import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { CHAT_PROJECT_INSTRUCTIONS_MAX_CHARS } from "../../agent/project-instructions.js";
import { toolIcons } from "./tool-icons.js";
/**
 * Chat-project container tools — let the agent manage its own project
 * (documents, instructions) instead of project CRUD being GUI-only.
 * All operations edit the project manifest (.mokun-chat-project.json) in the
 * project storage root; the Swift app reconciles its index from the manifest.
 */
export const CHAT_PROJECT_TOOLS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "list_project_chats",
      description:
        "List other conversations in the current dedicated chat project. The active chat and all other projects are excluded. Optionally filter by a natural-language query, then use read_project_chat for the full transcript.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Optional words or topic to find in sibling chat titles and messages"
          },
          maxResults: {
            type: "number",
            minimum: 1,
            maximum: 50,
            default: 50,
            description: "Maximum number of sibling chats to return"
          }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "read_project_chat",
      description:
        "Read the user and assistant transcript of one other conversation in the current dedicated chat project. Use the id returned by list_project_chats. The active chat and chats from other projects cannot be read.",
      parameters: {
        type: "object",
        properties: {
          sessionId: {
            type: "string",
            description: "Sibling chat id returned by list_project_chats"
          },
          maxChars: {
            type: "number",
            minimum: 1000,
            maximum: 50000,
            default: 20000,
            description: "Maximum transcript characters to return"
          }
        },
        required: ["sessionId"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "list_project_documents",
      description:
        "List this chat project's documents (its files marked In context, and older attached copies) and read-only context paths (names, paths, sizes).",
      parameters: { type: "object", properties: {} }
    }
  },
  {
    type: "function",
    function: {
      name: "save_project_document",
      description:
        "Register a file as a persistent PROJECT DOCUMENT so it survives this conversation and is indexed for project knowledge search. Use after creating a durable file the user wants kept with the project (e.g. a report you generated). The file joins the project's files (copied there, or just marked when it already is a project file) and is marked In context, so every chat of the project reads it; the result gives its path. To update a document Mokun saved earlier, write the new version as a file and pass replaces with that document's name: its content is replaced and no second copy appears.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Path of the file to register (workspace-relative or absolute)"
          },
          name: { type: "string", description: "Optional display name (defaults to the filename)" },
          replaces: {
            type: "string",
            description:
              "Name of an existing project document Mokun saved, to replace its content with this file (same file type). Documents the user added stay read-only."
          }
        },
        required: ["path"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "update_project_instructions",
      description:
        "Update this chat project's standing instructions (its persistent system rules). Use ONLY when the user asks for a durable behavior change for this project (e.g. 'from now on always cite sources here'). Pass the COMPLETE new instructions text — it replaces the previous instructions.",
      parameters: {
        type: "object",
        properties: {
          instructions: {
            type: "string",
            description:
              "The complete new project instructions (markdown, at most " +
              `${CHAT_PROJECT_INSTRUCTIONS_MAX_CHARS} characters; a longer text is refused, nothing is cut)`
          }
        },
        required: ["instructions"]
      }
    }
  }
];

export const CHAT_PROJECT_TOOLS_ICONS = toolIcons({
  read: ["list_project_chats", "read_project_chat", "list_project_documents"],
  write: ["save_project_document", "update_project_instructions"]
});
