import type { SessionMessaging } from "../../tools/definitions/handlers/session-message-tool-handlers.js";
import { sendSessionMessage, type SessionMessagingHost } from "./session-messages.js";
import { listSessionPeers } from "./session-message-peers.js";
import { readSessionTranscript } from "./session-message-read.js";

/** One conversation's host as the session tools reach it. */
export function sessionMessaging(host: SessionMessagingHost): SessionMessaging {
  return {
    sessionId: host.sessionId,
    list: (input) => listSessionPeers(host, input),
    send: (input) => sendSessionMessage(host, input),
    read: (input) => readSessionTranscript(host, input)
  };
}
