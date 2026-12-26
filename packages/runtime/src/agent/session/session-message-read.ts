// A peer chat's visible transcript, paged for the model.
import { type ChatStatus, chatStatus, sessionActivityOf } from "./session-activity.js";
import { type SessionMessagingHost } from "./session-messages.js";
import { titleOf } from "./session-message-titles.js";
import { renderTranscriptText } from "../../sessions/session-transcript-text.js";

export type SessionReadResult =
  | {
      ok: true;
      sessionId: string;
      title: string;
      status: ChatStatus;
      live: boolean;
      /** Visible turns the transcript shows, and the ones before / after them it leaves out. */
      shownTurns: number;
      omittedEarlierTurns: number;
      omittedLaterTurns: number;
      transcript: string;
    }
  | { ok: false; code: "empty" | "self" | "not_found"; error: string };

/**
 * A peer's visible transcript for the model: newest turns, `skipTurns` set
 * aside to page back, within `maxChars`. Reaches exactly what `open` reaches.
 */
export function readSessionTranscript(
  host: SessionMessagingHost,
  input: { sessionId: string; lastTurns?: number; skipTurns?: number; maxChars: number }
): SessionReadResult {
  const sessionId = input.sessionId.trim();
  if (!sessionId) return { ok: false, code: "empty", error: "No session id given." };
  if (sessionId === host.sessionId) {
    return {
      ok: false,
      code: "self",
      error: "That is this conversation's own id; its transcript is already in context."
    };
  }
  const peek = host.peek(sessionId);
  if (!peek) {
    return {
      ok: false,
      code: "not_found",
      error: `No conversation with id ${sessionId}. List the other sessions for their ids.`
    };
  }
  const rendered = renderTranscriptText(peek.messages, {
    lastTurns: Math.max(
      1,
      Math.min(MAX_READ_TURNS, Math.floor(input.lastTurns ?? DEFAULT_READ_TURNS))
    ),
    maxChars: input.maxChars,
    ...(input.skipTurns !== undefined ? { skipTurns: input.skipTurns } : {})
  });
  return {
    ok: true,
    sessionId,
    title: titleOf(
      host.savedSessions().find((meta) => meta.id === sessionId),
      peek.messages
    ),
    status: peek.state ? chatStatus(sessionActivityOf(peek.state)) : "idle",
    live: peek.state !== undefined,
    shownTurns: rendered.shownTurns,
    omittedEarlierTurns: rendered.omittedTurns,
    omittedLaterTurns: rendered.omittedLaterTurns,
    transcript: rendered.text
  };
}

/** @provenance design */
export const DEFAULT_READ_TURNS = 20;

/** @provenance cap */
export const MAX_READ_TURNS = 100;
