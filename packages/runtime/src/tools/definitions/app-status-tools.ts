import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";

/** `mokun_app_status`: this user's Mokun as it is set up right now (`app-help/app-status.ts`). */
export const APP_STATUS_TOOLS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "mokun_app_status",
      description:
        "Read how this user's Mokun is set up right now: release and computer, surface, the model and provider in use, the providers set up in the composer, " +
        "thinking level, approval mode, shell sandbox, write review, memory, skills, connectors and whether each is connected, " +
        "notifications. Use it when an answer about Mokun depends on the user's own settings. Never returns keys, tokens, addresses or paths.",
      parameters: { type: "object", properties: {} }
    }
  }
];

export const APP_STATUS_TOOLS_ICONS = toolIcons({ read: ["mokun_app_status"] });
