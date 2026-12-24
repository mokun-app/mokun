/**
 * The structured sender of a session message, read back from the envelope the
 * runtime itself wrote (`renderSessionMessage` in `session-messages.ts`) — for
 * rows stored before the origin carried the displayed body.
 */
import type { SessionMessageOrigin } from "../store/agent-store-types.js";

/** Opens every rendered message — a history row is a bare provider message, so this is how it is told apart there. */
export const SESSION_MESSAGE_ENVELOPE_HEAD = "[Message from another Mokun session:";

const ENVELOPE_HEAD_PATTERN = new RegExp(
  `^${SESSION_MESSAGE_ENVELOPE_HEAD.replace(/[[\]]/g, "\\$&")} (?:"([^\\n]*)" \\(session ([^)\\s]+)\\)|session ([^\\]\\s]+))\\]\n\n`
);
const ENVELOPE_FOOTER_HEAD = "\n\n[Sent by that session's agent, not by the user.";

/** Sender and body of a rendered session message; undefined when the text is not such an envelope. */
export function decodeSessionMessageEnvelope(
  text: string
): { origin: SessionMessageOrigin; body: string } | undefined {
  const head = ENVELOPE_HEAD_PATTERN.exec(text.trimStart());
  if (!head) return undefined;
  const sessionId = head[2] ?? head[3];
  if (!sessionId) return undefined;
  const rest = text.trimStart().slice(head[0].length);
  const footerAt = rest.lastIndexOf(ENVELOPE_FOOTER_HEAD);
  const body = (footerAt >= 0 ? rest.slice(0, footerAt) : rest).trim();
  const title = head[1];
  return { origin: { sessionId, ...(title ? { title } : {}), hop: 0, body }, body };
}

/** A restored user row with its structured sender: kept as stored, else decoded from its envelope. */
export function withSessionOrigin<
  T extends { role: string; text?: string; fromSession?: SessionMessageOrigin }
>(message: T): T {
  if (message.role !== "user") return message;
  if (message.fromSession) {
    if (message.fromSession.body !== undefined || typeof message.text !== "string") return message;
    const decoded = decodeSessionMessageEnvelope(message.text);
    return decoded
      ? { ...message, fromSession: { ...message.fromSession, body: decoded.body } }
      : message;
  }
  const decoded =
    typeof message.text === "string" ? decodeSessionMessageEnvelope(message.text) : undefined;
  return decoded ? { ...message, fromSession: decoded.origin } : message;
}
