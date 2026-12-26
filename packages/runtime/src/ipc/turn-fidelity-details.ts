/**
 * What the light wire of `turn-fidelity-plane.ts` holds back, retrieved on demand: a turn's full
 * steps (`fetchTurnDetails`) and a row's full reasoning, text and diff (`fetchMessageDetails`).
 */

import { splitDiffByFile, type FileDiff } from "../agent/presentation/file-changes.js";
import type { LiveTurnPresentation } from "../contracts/presentation-types.js";
import type { StoreMessage } from "../contracts/store-message.js";
import type { SessionData } from "../agent/theme.js";

export interface HeavyTurnDetails {
  turnId: string;
  assistantMessageId: string;
  /** Full, un-projected step timeline including command/diff/full reasoning. */
  turnPresentation: LiveTurnPresentation;
}

export interface HeavyMessageDetails {
  messageId: string;
  /** Full assistant reasoning when present. */
  reasoning?: string;
  /** Full message text (tool output / assistant body) when present. */
  text?: string;
  /**
   * UI-only unified diff from `presentation.diff` (write tools). Stripped on the
   * light open wire; expand recovers it here so Swift can paint Before/After.
   */
  diff?: string;
  /** `diff` taken apart per file when the call changed several; each file's own unified diff. */
  fileDiffs?: FileDiff[];
  /** A tool row's whole output (`presentation.detail.output` carries only a preview). */
  output?: string;
  /** A tool row's whole failure text, when the light wire cut it. */
  failure?: string;
}

/** The write diff of a message, and its per-file sections when the call changed several files. */
function setDiffDetails(details: HeavyMessageDetails, diff: unknown): void {
  if (typeof diff !== "string" || !diff) return;
  details.diff = diff;
  const files = splitDiffByFile(diff);
  if (files.length > 1) details.fileDiffs = files;
}

/** Find the heavy turn detail in an in-memory message list (active session). */
export function findTurnInMessages(
  messages: StoreMessage[],
  turnId: string
): HeavyTurnDetails | null {
  if (!turnId) return null;
  for (const message of messages) {
    if (message.role !== "assistant" || !message.turnPresentation) continue;
    if (message.turnPresentation.turnId === turnId) {
      // Strip the wire-only flag — store copies must never advertise deferred.
      const { bodiesDeferred: _deferred, ...full } = message.turnPresentation;
      return {
        turnId,
        assistantMessageId: message.id,
        turnPresentation: full
      };
    }
  }
  return null;
}

/** Find the heavy turn detail directly in a persisted session record. */
export function findTurnInSession(session: SessionData, turnId: string): HeavyTurnDetails | null {
  if (!turnId) return null;
  for (const message of session.messages) {
    const raw = message as {
      role?: string;
      id?: unknown;
      turnPresentation?: LiveTurnPresentation;
    };
    if (raw.role !== "assistant" || !raw.turnPresentation) continue;
    if (raw.turnPresentation.turnId === turnId) {
      const { bodiesDeferred: _deferred, ...full } = raw.turnPresentation;
      return {
        turnId,
        assistantMessageId: typeof raw.id === "string" ? raw.id : "",
        turnPresentation: full
      };
    }
  }
  return null;
}

/** Find full assistant/tool bodies in an in-memory message list (active session). */
export function findMessageReasoningInMessages(
  messages: StoreMessage[],
  messageId: string
): HeavyMessageDetails | null {
  if (!messageId) return null;
  for (const message of messages) {
    if (message.id !== messageId) continue;
    const details: HeavyMessageDetails = { messageId };
    if (typeof message.reasoning === "string" && message.reasoning) {
      details.reasoning = message.reasoning;
    }
    if (typeof message.text === "string" && message.text) {
      const toolBody =
        message.role === "tool" && typeof message.modelText === "string" && message.modelText
          ? message.modelText
          : message.text;
      details.text = toolBody;
    }
    setDiffDetails(details, message.presentation?.diff);
    if (!details.reasoning && details.text === undefined && details.diff === undefined) {
      return null;
    }
    return details;
  }
  return null;
}

/** Find full assistant/tool bodies in a persisted session record. */
export function findMessageReasoningInSession(
  session: SessionData,
  messageId: string
): HeavyMessageDetails | null {
  if (!messageId) return null;
  for (const message of session.messages) {
    const raw = message as {
      id?: unknown;
      role?: unknown;
      reasoning?: unknown;
      text?: unknown;
      modelText?: unknown;
      presentation?: { diff?: unknown };
    };
    if (raw.id !== messageId) continue;
    const details: HeavyMessageDetails = { messageId };
    if (typeof raw.reasoning === "string" && raw.reasoning) {
      details.reasoning = raw.reasoning;
    }
    if (typeof raw.text === "string" && raw.text) {
      const toolBody =
        raw.role === "tool" && typeof raw.modelText === "string" && raw.modelText
          ? raw.modelText
          : raw.text;
      details.text = toolBody;
    }
    setDiffDetails(details, raw.presentation?.diff);
    if (!details.reasoning && details.text === undefined && details.diff === undefined) {
      return null;
    }
    return details;
  }
  return null;
}
