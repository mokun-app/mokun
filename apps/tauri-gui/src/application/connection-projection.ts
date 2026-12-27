/** What the chat store shows of the client's connection status. */

import type { ConnectionStatus } from "../infrastructure/runtime/runtime-client.js";
import { runtimeFailureCode, type RuntimeFailureCode } from "../domain/runtime-failure.js";
import {
  INITIAL_CHAT_STORE_VIEW,
  type ChatStoreView,
  type StoreConnectionStatus
} from "./chat-store-view.js";

export interface ConnectionProjection {
  connection: StoreConnectionStatus;
  connectionFailure: RuntimeFailureCode | null;
  runtimeAttached: boolean;
}

export function projectConnection(status: ConnectionStatus): ConnectionProjection {
  return {
    connection: status.state,
    connectionFailure:
      status.state === "failed" || status.state === "incompatible"
        ? runtimeFailureCode(status.message)
        : null,
    runtimeAttached: status.state === "ready" && status.info.ownership === "attached"
  };
}

/** The view of a folder that cannot be connected: its error alone, nothing read from another. */
export function withoutFolder(view: ChatStoreView): ChatStoreView {
  const { connection, connectionFailure } = view;
  if (connection !== "failed" && connection !== "incompatible") return view;
  return { ...INITIAL_CHAT_STORE_VIEW, connection, connectionFailure };
}
