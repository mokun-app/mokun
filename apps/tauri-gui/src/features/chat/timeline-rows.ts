/**
 * The transcript's row pipeline: parse, turn-span tool ownership, outline
 * arrangement. A pure function of the wire `messages` and the
 * `liveTurn` — the timeline memoizes it on exactly those two, so stream frames
 * (which only grow the streaming text) never re-run it. Unchanged wire
 * messages keep their parsed row (`readCachedChatMessage`) and unchanged derived
 * rows keep their object identity, so memoized rows skip re-rendering.
 */

import {
  isUserVisible,
  readCachedChatMessage,
  readTurnPresentation,
  type ChatMessage,
  type TurnPresentationView
} from "../../domain/presentation.js";
import { arrangeTimelineRows, withoutOutlineSteps } from "./timeline-outline.js";
import { paintedMessageIds } from "./turn-timeline-segments.js";

function spanToolOwnership(
  messages: ChatMessage[],
  liveRail: TurnPresentationView | null
): { suppressed: Set<string>; reasoningByOwner: Map<string, string> } {
  const suppressed = new Set<string>();
  const reasoningByOwner = new Map<string, string>();
  let spanStart = 0;
  const closeSpan = (end: number, trailing: boolean): void => {
    let owner: ChatMessage | null = null;
    for (let i = end - 1; i >= spanStart; i--) {
      const message = messages[i];
      if (!message || message.role !== "assistant") continue;
      owner = message;
      break;
    }
    const liveOwned = trailing && (liveRail?.steps.length ?? 0) > 0;
    const rail = liveOwned ? liveRail : owner?.turnPresentation;
    if ((rail?.steps.length ?? 0) > 0) {
      const painted = paintedMessageIds(rail?.steps);
      const ownedReasoning: string[] = [];
      for (let i = spanStart; i < end; i++) {
        const message = messages[i];
        if (!message) continue;
        // Tools live in the turn rail — don't double-paint timeline tool rows.
        if (message.role === "tool") {
          suppressed.add(message.id);
          continue;
        }
        // A mid-turn assistant without prose only carried tool calls and
        // maybe reasoning; both live in the rail (Swift work-activity
        // coalesce). Keep the answer-bearing owner message.
        if (
          message.role === "assistant" &&
          (liveOwned || message.id !== owner?.id) &&
          !message.text.trim() &&
          !message.textDeferred &&
          !message.inlineWidget
        ) {
          suppressed.add(message.id);
          if (message.reasoning?.trim()) ownedReasoning.push(message.reasoning);
          continue;
        }
        // Mid-turn prose is an `answer` step of the rail (named by its
        // `messageId`) — painted there, in order between tool groups. The row
        // that carries a finished rail stays.
        if (
          message.role === "assistant" &&
          (liveOwned || message.id !== owner?.id) &&
          painted.has(message.id)
        ) {
          suppressed.add(message.id);
        }
      }
      if (owner && ownedReasoning.length > 0) {
        if (owner.reasoning?.trim()) ownedReasoning.push(owner.reasoning);
        reasoningByOwner.set(owner.id, ownedReasoning.join("\n\n"));
      }
    }
  };
  for (let i = 0; i < messages.length; i++) {
    if (messages[i]?.role === "user") {
      closeSpan(i, false);
      spanStart = i;
    }
  }
  closeSpan(messages.length, true);
  return { suppressed, reasoningByOwner };
}

export interface TimelineRows {
  rows: ChatMessage[];
  /** Suppressed message id → the visible row that represents it. */
  redirect: ReadonlyMap<string, string>;
  /** The live rail without outline steps; null while no live turn exists. */
  live: TurnPresentationView | null;
  /** The live rail has steps, so it owns the trailing span's tools. */
  liveSteps: boolean;
}

/** Wire messages that render, in wire order. */
export function readVisibleMessages(messages: ReadonlyArray<unknown>): ChatMessage[] {
  const parsed: ChatMessage[] = [];
  for (const message of messages) {
    const row = readCachedChatMessage(message);
    if (row && isUserVisible(row)) parsed.push(row);
  }
  return parsed;
}

function sameItems<T>(a: ReadonlyArray<T> | undefined, b: ReadonlyArray<T> | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((item, index) => item === b[index]);
}

/** Equal rails: same fields, steps compared by element identity. */
function sameTurn(
  a: TurnPresentationView | undefined,
  b: TurnPresentationView | undefined
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const left = a as unknown as Record<string, unknown>;
  const right = b as unknown as Record<string, unknown>;
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  return keys.every((key) =>
    key === "steps" ? sameItems(a.steps, b.steps) : Object.is(left[key], right[key])
  );
}

interface DerivedRow {
  reasoning: string | undefined;
  turn: TurnPresentationView | undefined;
  cards: ChatMessage[] | undefined;
  row: ChatMessage;
}

const derivedRows = new WeakMap<ChatMessage, DerivedRow>();

/** The row with the timeline's reasoning / rail / answer cards folded in; the same object while those are unchanged. */
function deriveRow(
  message: ChatMessage,
  reasoning: string | undefined,
  turn: TurnPresentationView | undefined,
  cards: ChatMessage[] | undefined
): ChatMessage {
  if (!reasoning && !cards && turn === message.turnPresentation) return message;
  const previous = derivedRows.get(message);
  if (
    previous &&
    previous.reasoning === reasoning &&
    sameItems(previous.cards, cards) &&
    sameTurn(previous.turn, turn)
  ) {
    return previous.row;
  }
  const row: ChatMessage = {
    ...message,
    ...(reasoning ? { reasoning } : {}),
    ...(turn ? { turnPresentation: turn } : {}),
    ...(cards ? { attachedCards: cards } : {})
  };
  derivedRows.set(message, { reasoning, turn, cards, row });
  return row;
}

export function buildTimelineRows(
  messages: ReadonlyArray<unknown>,
  liveTurn: unknown
): TimelineRows {
  const parsed = readVisibleMessages(messages);
  const liveRaw = readTurnPresentation(liveTurn);
  const liveSteps = (liveRaw?.steps.length ?? 0) > 0;
  const ownership = spanToolOwnership(parsed, liveSteps ? liveRaw : null);
  // Chapter dividers and the answer cards leave the rail (`timeline-outline.ts`).
  const arranged = arrangeTimelineRows(parsed, ownership.suppressed);
  const live = liveRaw ? withoutOutlineSteps(liveRaw, arranged.outlineCallIds) : null;
  const rows = arranged.rows.map((message) =>
    deriveRow(
      message,
      ownership.reasoningByOwner.get(message.id),
      message.turnPresentation
        ? withoutOutlineSteps(message.turnPresentation, arranged.outlineCallIds)
        : undefined,
      arranged.attachedCards.get(message.id)
    )
  );
  return { rows, redirect: arranged.redirect, live, liveSteps };
}
