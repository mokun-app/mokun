import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";
const SCOPE_PROPERTY = {
  type: "string" as const,
  enum: ["all", "documents", "code"],
  description:
    "all (default) = project documents plus workspace source code; documents = project docs and read-only paths only; code = workspace source only."
};

export const PROJECT_KNOWLEDGE_TOOLS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "search_project_knowledge",
      description:
        'Search every file in the chat\'s working folder by meaning and keywords — rules, notes, mails, calendars, PDFs, Word, Excel and slides (table rows come with their sheet, header labels and cell address) — plus project documents and workspace source code (indexed per symbol). Use it FIRST when you know WHAT you need but not WHERE, and before computing anything the user\'s own files could decide: which items count, which price or date applies, later corrections. level="files" answers "which files are about X?", then narrow with path. Hits carry a ref — open it with workspace_read. Use workspace_search when you already know the exact literal string or number.',
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description:
              "Natural language description of the behavior or concept, or a keyword. Natural language works better here than a regex."
          },
          maxResults: {
            type: "number",
            minimum: 1,
            maximum: 20,
            default: 8,
            description: "Maximum number of snippets to return."
          },
          refresh: {
            type: "boolean",
            default: false,
            description:
              "Re-index changed files before searching. Off by default — a background watcher already keeps the index current, and a refresh makes this call much slower. Enable only after large external changes (a branch switch, a dependency install)."
          },
          scope: SCOPE_PROPERTY,
          level: {
            type: "string",
            enum: ["chunks", "files"],
            default: "chunks",
            description:
              '"files" returns one card per matching file (title, sheets/slides/headings, dates, extract); "chunks" (default) returns passages and table rows.'
          },
          path: {
            type: "string",
            description:
              "Only search inside this folder or file (e.g. one workbook picked from a files-level search)."
          }
        },
        required: ["query"]
      }
    }
  }
];

export const PROJECT_KNOWLEDGE_TOOLS_ICONS = toolIcons({
  search: ["search_project_knowledge"]
});
