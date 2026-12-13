/** One older-transcript page as `fetchOlderMessages` answers it. */

import { isRecord } from "../domain/is-record.js";
import type { WireMessage } from "./chat-stream-reducer.js";

export interface OlderPage {
  messages: WireMessage[];
  olderAvailable: boolean;
}

export function readOlderPage(result: unknown): OlderPage | null {
  if (!isRecord(result) || !Array.isArray(result.messages)) return null;
  const messages: WireMessage[] = [];
  for (const item of result.messages) {
    if (!isRecord(item) || typeof item.id !== "string") return null;
    const order = (item as { order?: unknown }).order;
    messages.push({
      ...item,
      id: item.id,
      order: typeof order === "number" ? order : Number.POSITIVE_INFINITY
    } as WireMessage);
  }
  return { messages, olderAvailable: result.olderAvailable === true };
}
