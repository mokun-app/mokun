import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";
/**
 * Chat tools whose result is a card in the transcript, drawn from the tool
 * row's presentation: follow-up chips (`agent/presentation/follow-ups.ts`) and
 * the place card (`agent/presentation/places.ts`). Neither runs anything.
 */
export const CHAT_CARD_TOOLS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "suggest_followups",
      description:
        "Show 2 to 4 clickable follow-up prompts as chips below your answer; a click sends the text as the user's next message. " +
        "Call it at most once per turn, in the same message as your final answer, and only when there are natural next steps. Never make it the only content of a message. " +
        "Write each prompt as the user would type it, in the user's language, about 60 characters at most, without numbering.",
      parameters: {
        type: "object",
        properties: {
          suggestions: {
            type: "array",
            items: { type: "string" },
            description: "2 to 4 short prompts the user might send next."
          }
        },
        required: ["suggestions"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "show_places",
      description:
        "Show the places you name or recommend as a map card with a numbered list and buttons that open each place in Apple Maps or Google Maps. " +
        "Use it when the user asks about places: restaurants, sights, addresses, where something is, stops of a trip. " +
        "Give each place's name and, when you know it, its street address — never coordinates. Then answer as usual; do not repeat the addresses as a list unless asked.",
      parameters: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: "Short card title, e.g. the kind of place and area."
          },
          region: {
            type: "string",
            description: "Area that disambiguates the search, e.g. a city and country."
          },
          places: {
            type: "array",
            description: "1 to 10 places, in the order the card should number them.",
            items: {
              type: "object",
              properties: {
                name: { type: "string", description: "Name of the place." },
                address: { type: "string", description: "Street address, if known." },
                note: { type: "string", description: "One short line on why it is listed." }
              },
              required: ["name"]
            }
          }
        },
        required: ["places"]
      }
    }
  }
];

export const CHAT_CARD_TOOLS_ICONS = toolIcons({
  search: ["show_places"],
  write: ["suggest_followups"]
});
