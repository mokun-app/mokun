import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";
const ADDRESS_LIST = { type: "array", items: { type: "string" } };

/**
 * `draft_email`: the mail is shown as an editable card with an Open-in-Mail
 * button (`agent/presentation/email-draft.ts`); nothing is sent by the model.
 */
export const EMAIL_DRAFT_TOOLS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "draft_email",
      description:
        "Draft an e-mail the user asked you to write. The user gets an editable card (every field) and can open it in their mail app; nothing is sent. " +
        "Fill recipients only with addresses the user gave you — never invent one. Subject and plain-text body, with greeting and sign-off, in the user's language.",
      parameters: {
        type: "object",
        properties: {
          to: { ...ADDRESS_LIST, description: "Recipient addresses, only if the user named them." },
          cc: { ...ADDRESS_LIST, description: "Cc addresses, only if the user named them." },
          bcc: { ...ADDRESS_LIST, description: "Bcc addresses, only if the user named them." },
          subject: { type: "string", description: "Subject line." },
          body: { type: "string", description: "Plain-text body including greeting and sign-off." }
        },
        required: ["body"]
      }
    }
  }
];

export const EMAIL_DRAFT_TOOLS_ICONS = toolIcons({
  write: ["draft_email"]
});
