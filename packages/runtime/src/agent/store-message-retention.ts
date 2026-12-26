/**
 * AgentStore transcript retention — fidelity first, no hard message count.
 *
 * The wire viewport (`WIRE_MESSAGE_VIEWPORT`) already bounds what the GUI
 * snapshot carries. The store must keep full fidelity for session restore,
 * cold-start history, and soak audits (AGENTS.md: never rebuild model history
 * from truncated display stubs). A fixed message-count cap would delete
 * mid-session evidence.
 *
 * Retention is identity: return the list unchanged. Call sites stay behind
 * `capMessages` so a future byte-/epoch-based policy can plug in without
 * rewriting every reducer.
 */

import type { StoreMessage } from "../contracts/store-message.js";

/** No count ceiling — wire viewport + dual-channel slim own UI/payload size. */
export function capMessages(messages: StoreMessage[]): StoreMessage[] {
  return messages;
}
