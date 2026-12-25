/** Opens every rendered message — a history row is a bare provider message, so this is how it is told apart there. */
export const SESSION_MESSAGE_ENVELOPE_HEAD = "[Message from another Mokun session:";

/** A message of either shape: a store row (`text`, `fromSession`) or a provider history message (`content`). */
export interface SessionSourcedProbe {
  role: string;
  text?: string;
  content?: unknown;
  fromSession?: unknown;
}

/**
 * True for a user-role message another conversation sent. The structured
 * sender decides when the row has one; a provider history message carries only
 * the envelope the renderer writes.
 */
export function isSessionSourced(message: SessionSourcedProbe): boolean {
  if (message.role !== "user") return false;
  if (message.fromSession) return true;
  const text = typeof message.content === "string" ? message.content : message.text;
  return typeof text === "string" && text.trimStart().startsWith(SESSION_MESSAGE_ENVELOPE_HEAD);
}
