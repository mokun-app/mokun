/**
 * Per-message actions a row paints. The runtime decides which a message offers
 * (`message.actions`, `agent/presentation/message-actions.ts`); this module
 * adds the copy button, which needs no runtime fact, and hides the rest while a
 * run is in flight, which the runtime refuses for all of them. Execution lives
 * in `use-app-commands.ts` over the IPC method map.
 */

import type { ChatMessage } from "../domain/presentation.js";

export type MessageActionKind = "copy" | "regenerate" | "edit" | "rewind" | "fork";

export function availableActionsFor(
  message: ChatMessage,
  { generating = false }: { generating?: boolean } = {}
): MessageActionKind[] {
  if (message.role !== "user" && message.role !== "assistant") return [];
  return ["copy", ...(generating ? [] : (message.actions ?? []))];
}
