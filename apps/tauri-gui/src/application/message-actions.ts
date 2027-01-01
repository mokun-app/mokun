/**
 * Per-message actions a row paints. The runtime decides which a message offers
 * (`message.actions`, `agent/presentation/message-actions.ts`); this module
 * adds the copy button, which needs no runtime fact, and hides the rest while a
 * run is in flight, which the runtime refuses for all of them. Execution lives
 * in `use-app-commands.ts` over the IPC method map.
 */

import type { MessageRuntimeAction } from "../domain/message-runtime-actions.js";
import type { ChatMessage } from "../domain/presentation.js";

/** `undoRewind` belongs to a notice row, which paints its own button. */
export type MessageActionKind = "copy" | Exclude<MessageRuntimeAction, "undoRewind">;

export function availableActionsFor(
  message: ChatMessage,
  { generating = false }: { generating?: boolean } = {}
): MessageActionKind[] {
  if (message.role !== "user" && message.role !== "assistant") return [];
  const offered = (message.actions ?? []).filter((action) => action !== "undoRewind");
  return ["copy", ...(generating ? [] : offered)];
}
