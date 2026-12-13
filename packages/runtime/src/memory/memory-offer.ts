/**
 * The one question that offers general chats their memory opt-in: built from
 * catalog phrases (`ask.memory_offer.*`) so every client shows it in its own
 * language, and read back by option id, never by label text.
 */

import { phrase } from "../agent/presentation/display-catalog/render-phrase.js";
import { phrasedQuestion } from "../agent/presentation/user-input-phrases.js";
import type { UserInputRequest } from "../tools/definitions/handlers/user-input-tool-handlers.js";

const TURN_ON = { id: "on", label: phrase("ask.memory_offer.approve") } as const;
const NOT_NOW = { id: "off", label: phrase("ask.memory_offer.deny") } as const;

export function memoryOfferRequest(): UserInputRequest {
  return {
    id: "memory-offer",
    steps: [
      {
        id: "memory",
        kind: "choice",
        ...phrasedQuestion({
          question: phrase("ask.memory_offer.question"),
          reason: phrase("ask.memory_offer.reason"),
          options: [{ ...TURN_ON }, { ...NOT_NOW }]
        }),
        allowFreeform: false
      }
    ]
  };
}

/** What the user chose: `null` when the question was dismissed or never answered. */
export function memoryOfferChoice(
  resolution: { answers: ReadonlyArray<{ optionId?: string }> } | null
): "on" | "off" | null {
  const optionId = resolution?.answers[0]?.optionId;
  if (optionId === TURN_ON.id) return "on";
  if (optionId === NOT_NOW.id) return "off";
  return null;
}
