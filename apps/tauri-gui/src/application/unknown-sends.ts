/**
 * Per chat, the one send that may or may not have reached the runtime: an
 * identical resend repeats its `clientMessageId` so the runtime admits it once.
 * A user row newer than the send (it landed) or the transport's own timeout
 * (it can no longer land) settles it.
 */

import { ACTION_REQUEST_TIMEOUT_MS } from "../infrastructure/runtime/runtime-client.js";
import type { WireMessage } from "./chat-stream-reducer.js";

interface UnknownSend {
  id: string;
  text: string;
  userOrder: number;
  expiresAt: number;
}

function newestUserOrder(messages: readonly WireMessage[]): number {
  let newest = -1;
  for (const message of messages) {
    const sent = message.role === "user" && !message.pullRequestNews;
    if (sent && message.order > newest) newest = message.order;
  }
  return newest;
}

export class UnknownSends {
  private readonly entries = new Map<string, UnknownSend>();

  /** The unknown send of `text` still worth repeating in this chat, if any. */
  pending(
    sessionId: string,
    text: string,
    shown: { focusedSessionId: string | null; messages: readonly WireMessage[] }
  ): UnknownSend | undefined {
    const entry = this.entries.get(sessionId);
    if (!entry) return undefined;
    const landed =
      sessionId === shown.focusedSessionId && newestUserOrder(shown.messages) > entry.userOrder;
    if (landed || Date.now() > entry.expiresAt) {
      this.entries.delete(sessionId);
      return undefined;
    }
    return entry.text === text ? entry : undefined;
  }

  record(sessionId: string, id: string, text: string, messages: readonly WireMessage[]): void {
    this.entries.set(sessionId, {
      id,
      text,
      userOrder: newestUserOrder(messages),
      expiresAt: Date.now() + ACTION_REQUEST_TIMEOUT_MS
    });
  }

  clear(sessionId: string): void {
    this.entries.delete(sessionId);
  }
}
