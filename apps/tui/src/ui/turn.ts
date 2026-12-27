/**
 * A turn as the desktop client's timeline builds it: the rows it keeps, the one rail per turn with
 * mid-turn prose as its `answer` steps, and each step's body from the tool row behind it.
 */

import { buildTimelineRows } from "../../../tauri-gui/src/features/chat/timeline-rows.js";
import { resolveStepBody } from "../../../tauri-gui/src/features/chat/step-body.js";
import {
  answerStepText,
  stepsBesideRow
} from "../../../tauri-gui/src/features/chat/turn-timeline-segments.js";
import {
  readCachedChatMessage,
  type ChatMessage,
  type ChatStepView
} from "../../../tauri-gui/src/domain/presentation.js";

import type { StepDetails } from "./step-details.js";
import { stepLines, type StepExtras } from "./steps.js";
import { paint } from "./theme.js";
import { fit } from "./lines.js";

export { buildTimelineRows };

export interface TurnContext {
  width: number;
  expanded: boolean;
  messageFor: (toolCallId: string) => ChatMessage | undefined;
  details: StepDetails;
  prose: (key: string, markdown: string) => readonly string[];
}

/** The tool rows by the call they answer, hidden ones included: a rail step opens to one. */
export function toolRows(messages: ReadonlyArray<unknown>): Map<string, ChatMessage> {
  const rows = new Map<string, ChatMessage>();
  for (const raw of messages) {
    const message = readCachedChatMessage(raw);
    if (message?.role === "tool" && message.toolCallId) rows.set(message.toolCallId, message);
  }
  return rows;
}

/** The step's tool row detail; once opened, what the wire cut is fetched. */
function extrasOf(step: ChatStepView, context: TurnContext): StepExtras {
  const message = step.toolCallId ? context.messageFor(step.toolCallId) : undefined;
  if (!message || step.phase === "running" || step.phase === "pending") return {};
  const body = resolveStepBody(step, message);
  if (!body) return {};
  const inline = body.diffMessage?.presentation?.diff;
  const cut =
    (body.diffMessage !== null && !inline) ||
    body.detail?.output?.truncated === true ||
    body.detail?.failureTruncated === true;
  const full = context.expanded && cut ? context.details.of(message) : undefined;
  const output = body.detail?.output;
  const detail = body.detail && {
    ...body.detail,
    ...(output && full?.output ? { output: { ...output, preview: full.output } } : {}),
    ...(full?.failure ? { failure: full.failure } : {})
  };
  return { detail, diff: full?.diff ?? inline };
}

export function railLines(steps: readonly ChatStepView[], context: TurnContext): string[] {
  return steps.flatMap((step) => {
    if (step.kind !== "answer") {
      return stepLines(step, context.width, context.expanded, extrasOf(step, context));
    }
    const text = answerStepText(step);
    return text ? ["", ...context.prose(step.id, text), ""] : [];
  });
}

/** The rail a stored row draws above its own prose. */
export function rowRail(message: ChatMessage, context: TurnContext): string[] {
  return railLines(stepsBesideRow(message.turnPresentation?.steps ?? [], message.id), context);
}

/** A row the timeline lifts out of the rail: a chapter divider, a card or follow-ups. */
export function outlineLines(message: ChatMessage, width: number): string[] {
  const presentation = message.presentation;
  if (presentation?.chapter) {
    return ["", paint.accent(fit(`── ${presentation.chapter.title} ──`, width))];
  }
  const card =
    presentation?.sideTask ??
    presentation?.emailDraft ??
    presentation?.places ??
    presentation?.followUps;
  if (!presentation || !card) return [];
  const summary = presentation.summary ? ` · ${presentation.summary}` : "";
  return ["", paint.muted(fit(`◇ ${presentation.title}${summary}`, width))];
}
