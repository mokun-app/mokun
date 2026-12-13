/**
 * Pure decisions of talk mode's stream: which answer a chunk belongs to, when a lost
 * connection is worth another attempt, and why the runtime ended a session. Swift twins:
 * `TalkTurnPolicy.turn / isStale / segmentKey` and `TalkStreamRecovery`.
 */

import type { StreamFailure } from "../../domain/speech-transport.js";

/** The turn a chunk id belongs to: the number before its first dot (turns only rise in a session). */
export function turnOfChunk(chunkId: string): number | null {
  const head = chunkId.split(".", 1)[0] ?? "";
  return /^\d+$/.test(head) ? Number(head) : null;
}

/**
 * Whether audio of `chunkId` belongs to an answer the user already cut off: its turn is at or
 * below the interrupted one. An id without a turn (read-aloud, `r.<n>`) is never stale.
 */
export function isStaleChunk(chunkId: string, interruptedTurn: number | null): boolean {
  if (interruptedTurn === null) return false;
  const turn = turnOfChunk(chunkId);
  return turn !== null && turn <= interruptedTurn;
}

/** `<turn>.<segment>.<n>` -> `<turn>.<segment>`: chunks of one stretch of text share their offsets. */
export function segmentKeyOfChunk(chunkId: string): string {
  return chunkId.split(".").slice(0, 2).join(".");
}

/**
 * How long the runtime keeps a talk session after its reader left.
 * @provenance contract — the runtime's reconnect grace of a talk stream.
 */
export const RECONNECT_GRACE_MS = 20_000;
/** Kept free of the window so the last request can answer before the runtime lets go. @provenance design */
const SAFETY_MARGIN_MS = 4_000;
/** First pause before a retry; every next one doubles. @provenance design */
const FIRST_DELAY_MS = 400;
/** The pause stops doubling here (about 25 s), far past the grace window. @provenance design */
const MAX_DOUBLINGS = 6;

/**
 * The pause before attempt `attempt` (0-based) once the connection has been lost for
 * `elapsedMs`; null when another attempt could no longer land inside the grace window.
 */
export function reconnectDelay(attempt: number, elapsedMs: number): number | null {
  const pause = FIRST_DELAY_MS * 2 ** Math.min(attempt, MAX_DOUBLINGS);
  return elapsedMs + pause <= RECONNECT_GRACE_MS - SAFETY_MARGIN_MS ? pause : null;
}

/**
 * Whether connecting again may heal it: the network, a server hiccup, or the reader slot the
 * runtime has not freed yet (409). A missing stream (404), a refused credential or a bad id
 * never heal.
 */
export function isRetryableFailure(failure: StreamFailure): boolean {
  if (failure.kind === "network") return true;
  return (
    failure.kind === "status" &&
    (failure.status === 409 || failure.status === 408 || failure.status >= 500)
  );
}

/** Why a talk session ended on the runtime's side; `null` = an ending the user asked for or expects. */
export type TalkEndNotice = "idle" | "overflow" | "unavailable" | "unexpected";

export function endNoticeOf(reason: string): TalkEndNotice | null {
  switch (reason) {
    case "done":
    case "stopped":
    case "cancelled":
      return null;
    case "idle":
    case "overflow":
    case "unavailable":
      return reason;
    default:
      return "unexpected";
  }
}
