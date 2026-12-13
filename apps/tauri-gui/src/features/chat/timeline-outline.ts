/**
 * Outline rows inside turn-owned spans (`ChatTimeline.spanToolOwnership`):
 * tool rows of a span whose turn rail owns its tools are suppressed — except
 * the outline rows (and the cards: e-mail draft, places, side task,
 * follow-up chips), which are lifted out of the rail. A chapter divider moves
 * above the turn block (right after the span's user message). The answer
 * cards (side task, e-mail draft, places) become part of the span's carrier
 * assistant row (`attachedCards`, drawn before its footer; a span without an
 * assistant keeps them as rows); follow-up chips follow the span as their own
 * row. Their steps leave the rail (`withoutOutlineSteps`). Every other
 * suppressed row redirects to the visible row that now carries it, so outline
 * / find jumps still land.
 */

import type { ChatMessage, TurnPresentationView } from "../../domain/presentation.js";

export interface ArrangedTimeline {
  rows: ChatMessage[];
  /** Suppressed message id → the visible row that represents it. */
  redirect: Map<string, string>;
  /** Carrier assistant row id → the answer cards drawn inside it. */
  attachedCards: Map<string, ChatMessage[]>;
  /** Tool-call ids of outline rows (their rail steps are dropped). */
  outlineCallIds: Set<string>;
}

function outlineKind(message: ChatMessage): "chapter" | "card" | "followUps" | null {
  if (message.role !== "tool") return null;
  const presentation = message.presentation;
  if (presentation?.chapter) return "chapter";
  if (presentation?.sideTask || presentation?.emailDraft || presentation?.places) return "card";
  if (presentation?.followUps) return "followUps";
  return null;
}

export function arrangeTimelineRows(
  messages: readonly ChatMessage[],
  suppressed: ReadonlySet<string>
): ArrangedTimeline {
  const rows: ChatMessage[] = [];
  const redirect = new Map<string, string>();
  const attachedCards = new Map<string, ChatMessage[]>();
  const outlineCallIds = new Set<string>();
  let spanStart = 0;

  const closeSpan = (end: number): void => {
    const spanRows: ChatMessage[] = [];
    const cards: ChatMessage[] = [];
    const followUps: ChatMessage[] = [];
    const hidden: string[] = [];
    let hoist = 0;
    for (let i = spanStart; i < end; i += 1) {
      const message = messages[i];
      if (!message) continue;
      const kind = outlineKind(message);
      if (kind && message.toolCallId) outlineCallIds.add(message.toolCallId);
      if (i === spanStart && message.role === "user") {
        spanRows.push(message);
        hoist = 1;
        continue;
      }
      if (!suppressed.has(message.id)) {
        spanRows.push(message);
      } else if (kind === "chapter") {
        spanRows.splice(hoist, 0, message);
        hoist += 1;
      } else if (kind === "card") {
        cards.push(message);
      } else if (kind === "followUps") {
        followUps.push(message);
      } else {
        hidden.push(message.id);
      }
    }
    let answer: string | undefined;
    for (let i = spanRows.length - 1; i >= 0; i -= 1) {
      const row = spanRows[i];
      if (row?.role === "assistant") {
        answer = row.id;
        break;
      }
    }
    const carrier = answer ?? spanRows[0]?.id;
    if (carrier) for (const id of hidden) redirect.set(id, carrier);
    if (answer && cards.length > 0) {
      attachedCards.set(answer, cards);
      for (const card of cards) redirect.set(card.id, answer);
    }
    rows.push(...spanRows, ...(answer ? [] : cards), ...followUps);
  };

  for (let i = 0; i < messages.length; i += 1) {
    if (i > spanStart && messages[i]?.role === "user") {
      closeSpan(i);
      spanStart = i;
    }
  }
  closeSpan(messages.length);
  return { rows, redirect, attachedCards, outlineCallIds };
}

/** The rail without the outline tools' steps (same reference when none applies). */
export function withoutOutlineSteps(
  turn: TurnPresentationView,
  outlineCallIds: ReadonlySet<string>
): TurnPresentationView {
  if (outlineCallIds.size === 0) return turn;
  const steps = turn.steps.filter(
    (step) => !step.toolCallId || !outlineCallIds.has(step.toolCallId)
  );
  return steps.length === turn.steps.length ? turn : { ...turn, steps };
}
