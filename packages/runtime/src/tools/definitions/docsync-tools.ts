import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";
export const DOCSYNC_TOOLS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "search_docs",
      description:
        "Search the locally synced, version-pinned framework/library documentation. " +
        "Returns the most relevant sections for the synced libraries and versions, with no internet needed; a library that is not synced returns no hit (or says the docs are not synced). " +
        "Try this before web_search for API/usage questions about libraries this project uses.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description:
              "What to look up, e.g. 'useEffect cleanup function' or 'next.js middleware matcher'"
          },
          tech: {
            type: "string",
            description: "Optional: limit to one tech, e.g. 'react', 'next', 'typescript'"
          },
          maxResults: { type: "number", minimum: 1, maximum: 20, default: 6 }
        },
        required: ["query"]
      }
    }
  }
];

export const DOCSYNC_TOOLS_ICONS = toolIcons({
  search: ["search_docs"]
});
