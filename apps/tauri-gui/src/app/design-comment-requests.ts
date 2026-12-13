/**
 * The runtime requests behind the comment pins (`use-design-comments.ts`):
 * applying pin ops on a revision, and sending pins into their chat. Pure of
 * React state, so the hook only decides what lands on screen.
 */

import type { ChatStore } from "../application/chat-store.js";
import { readDesignPins, type DesignPinAnchor, type DesignPins } from "../domain/design-catalog.js";
import type { DesignMotionMoment } from "../domain/design-motion.js";
import { isRecord } from "../domain/is-record.js";
import { uiText } from "../i18n/ui-text.js";
import { ipcFailure } from "./use-design-preview-actions.js";

export type PinOp =
  | { op: "add"; anchor: DesignPinAnchor; text: string; at?: number; scene?: string }
  | { op: "update"; id: string; resolved: boolean }
  | { op: "remove"; id: string };

/** The page whose pins a request is about. */
export interface PinTarget {
  sessionId: string;
  pageRef: string;
}

/** The add op of a pin; on a motion page it carries the moment of the film it was placed at. */
export function addPinOp(
  anchor: DesignPinAnchor,
  text: string,
  moment?: DesignMotionMoment | null
): PinOp {
  return { op: "add", anchor, text, ...(moment ?? {}) };
}

/** The ids of pins the runtime marked `detached` (their element left the page). */
export function readDetachedPinIds(value: unknown): Set<string> {
  const list = isRecord(value) && Array.isArray(value.comments) ? value.comments : [];
  return new Set(
    list.flatMap((entry) =>
      isRecord(entry) && entry.detached === true && typeof entry.id === "string" ? [entry.id] : []
    )
  );
}

/** What applying pin ops came to: the runtime's last answer, the pins it left, or why not. */
export interface PinOpsAnswer {
  /** The last answer to show (a conflict answer carries the current pins); null: none came. */
  result: unknown;
  pins: DesignPins | null;
  error: string | null;
}

/** Ops apply on the revision the client saw; a conflict re-applies them once on the current pins. */
export async function applyPinOps(
  chatStore: ChatStore,
  target: PinTarget,
  ops: PinOp[],
  baseRevision: number
): Promise<PinOpsAnswer> {
  let base = baseRevision;
  let result: unknown = null;
  for (const _attempt of [0, 1]) {
    const outcome = await chatStore.executeRaw("updateArtifactComments", {
      sessionId: target.sessionId,
      path: target.pageRef,
      baseRevision: base,
      ops
    });
    if (outcome.kind !== "ok") {
      const message = "message" in outcome ? outcome.message : uiText("app.design.commentNotSaved");
      return { result, pins: null, error: message };
    }
    result = outcome.result;
    const next = readDesignPins(result);
    if (isRecord(result) && result.conflict === true) {
      base = next.revision;
      continue;
    }
    if (isRecord(result) && result.success === false) {
      const reason = result.error;
      const error =
        typeof reason === "string" && reason ? reason : uiText("app.design.commentNotSaved");
      return { result, pins: null, error };
    }
    return { result, pins: next, error: null };
  }
  return { result, pins: null, error: null };
}

/**
 * Sends open pins (all, or the named ones) into the chat that owns the page:
 * the runtime words the message, shows only the user's words plus a chip per
 * element, and marks the pins sent. Resolves to its answer (the pins it left,
 * read like a listing); throws why nothing was sent. Each call is one user
 * action, so it carries a fresh `clientMessageId`.
 */
export async function sendPinsRequest(
  chatStore: ChatStore,
  target: PinTarget,
  pinIds: string[] | undefined
): Promise<unknown> {
  const clientMessageId = crypto.randomUUID();
  const outcome = await chatStore.executeRaw(
    "sendArtifactComments",
    {
      sessionId: target.sessionId,
      path: target.pageRef,
      ...(pinIds ? { pinIds } : {}),
      clientMessageId
    },
    { sessionId: target.sessionId }
  );
  const failure = ipcFailure(outcome);
  if (failure) throw new Error(failure);
  return outcome.kind === "ok" ? outcome.result : null;
}
