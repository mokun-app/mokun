/**
 * A turn as the desktop client's timeline builds it: the rows it keeps, the one rail per turn with
 * mid-turn prose as its `answer` steps, and each step's body from the tool row behind it.
 */

import {
  answerStepText,
  deriveTurnRail,
  needsSyntheticThought,
  stepsBesideRow,
  syntheticThought
} from "../../../tauri-gui/src/features/chat/turn-timeline-segments.js";
import {
  readCachedChatMessage,
  type ChatMessage,
  type TurnPresentationView
} from "../../../tauri-gui/src/domain/presentation.js";

import { fit } from "./lines.js";
import { groupRows } from "./rail-group.js";
import { plainRows, type Row } from "./rows.js";
import { paint } from "./theme.js";
import type { TurnContext } from "./turn-context.js";

/** The tool rows by the call they answer, hidden ones included: a rail step opens to one. */
export function toolRows(messages: ReadonlyArray<unknown>): Map<string, ChatMessage> {
  const rows = new Map<string, ChatMessage>();
  for (const raw of messages) {
    const message = readCachedChatMessage(raw);
    if (message?.role === "tool" && message.toolCallId) rows.set(message.toolCallId, message);
  }
  return rows;
}

/** The blocks of a rail in order: groups, and the prose between them. */
export function railBlocks(
  turn: Pick<TurnPresentationView, "turnId" | "steps" | "groups">,
  live: boolean,
  context: TurnContext
): Row[][] {
  const { segments, groupBeats } = deriveTurnRail(turn.steps, turn.groups ?? [], live);
  return segments.map((segment, index) => {
    if (segment.kind === "answer") {
      return plainRows(context.prose(segment.id, answerStepText(segment.step)));
    }
    const beats = groupBeats.get(segment.id)?.views ?? [];
    const trailing = live && index === segments.length - 1;
    return groupRows(turn.turnId, segment, beats, trailing, context);
  });
}

/** The rail a stored row draws above its own prose. */
export function storedRail(message: ChatMessage, turn: TurnPresentationView): TurnPresentationView {
  return { ...turn, steps: [...stepsBesideRow(turn.steps, message.id)] };
}

/** The live rail, with a running thought from the first word of it on. */
export function liveRail(
  turn: TurnPresentationView | null,
  reasons: boolean,
  since: number
): TurnPresentationView {
  const rail = turn ?? { turnId: "live", steps: [], startedAt: since };
  if (!needsSyntheticThought(rail.steps, true, reasons)) return rail;
  return { ...rail, steps: [...rail.steps, syntheticThought(rail.turnId, since)] };
}

/** A row the timeline lifts out of the rail: a chapter divider, a card or follow-ups. */
export function outlineLines(message: ChatMessage, width: number): string[] {
  const presentation = message.presentation;
  if (presentation?.chapter) {
    return [paint.accent(fit(`── ${presentation.chapter.title} ──`, width))];
  }
  const card =
    presentation?.sideTask ??
    presentation?.emailDraft ??
    presentation?.places ??
    presentation?.followUps;
  if (!presentation || !card) return [];
  const summary = presentation.summary ? ` · ${presentation.summary}` : "";
  return [paint.muted(fit(`◇ ${presentation.title}${summary}`, width))];
}
