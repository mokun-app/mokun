import { isRecord } from "./is-record.js";

/** The chat that sent a message (`agent/session/session-messages.ts` in the runtime); `body` is the message without its model-facing envelope. */
export interface SessionSender {
  sessionId: string;
  title?: string;
  body?: string;
}

/** A tolerant read: a malformed sender is no sender. */
export function readSessionSender(value: unknown): SessionSender | undefined {
  if (!isRecord(value)) return undefined;
  const { sessionId, title, body } = value;
  if (typeof sessionId !== "string" || sessionId.length === 0) return undefined;
  return {
    sessionId,
    ...(typeof title === "string" && title.length > 0 ? { title } : {}),
    ...(typeof body === "string" ? { body } : {})
  };
}
