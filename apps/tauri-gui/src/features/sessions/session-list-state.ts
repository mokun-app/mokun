/**
 * What the sidebar list can say before it has chats: its first answer is on the way, or the runtime
 * is unreachable. The connection and the first listing decide; an empty list is only "No chats yet"
 * once the runtime has answered.
 */

import type { StoreConnectionStatus } from "../../application/chat-store-view.js";

export type SessionListState = "ready" | "loading" | "error";

export function sessionListState(
  connection: StoreConnectionStatus | undefined,
  listed: boolean
): SessionListState {
  switch (connection) {
    case "failed":
    case "incompatible":
    case "stopped":
      return "error";
    case "ready":
      return listed ? "ready" : "loading";
    default:
      return "loading";
  }
}
