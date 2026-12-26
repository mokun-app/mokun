/**
 * Answering an inline widget (`create_inline_widget` `replies` / `items[].reply`).
 *
 * A click is the user's next message, nothing else: no second ask plane beside
 * `request_user_input` (the run is not paused — a widget reply arrives like a
 * typed message, queued while a run is busy). The runtime words it from the
 * STORED widget — clients name only the message and the target, never text —
 * so the reply the user saw is the reply that is sent. A widget answers once:
 * `InlineWidget.chosen` records the target and every client draws the rest inert.
 */
import type { AgentState } from "../contracts/agent-state.js";
import type { InlineWidgetChoice, StoreMessage } from "../contracts/store-message.js";
import { isRecord } from "../utils/unknown-record.js";

export interface InlineWidgetReplyRequest {
  messageId: string;
  target: InlineWidgetChoice;
}

export type InlineWidgetReplyResolution =
  { ok: true; text: string; alreadyChosen: boolean } | { ok: false; error: string };

/** `{messageId, item}` or `{messageId, reply}` — exactly one target index. */
export function parseInlineWidgetReplyRequest(
  params: unknown
): InlineWidgetReplyRequest | { error: string } {
  if (!isRecord(params)) return { error: "params must be an object" };
  const messageId = typeof params.messageId === "string" ? params.messageId.trim() : "";
  if (!messageId) return { error: "messageId is required" };
  const index = (value: unknown) =>
    typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;
  const item = index(params.item);
  const reply = index(params.reply);
  if (item !== undefined && reply === undefined) return { messageId, target: { item } };
  if (reply !== undefined && item === undefined) return { messageId, target: { reply } };
  return { error: "name exactly one target: item or reply" };
}

function sameTarget(a: InlineWidgetChoice, b: InlineWidgetChoice): boolean {
  return a.item === b.item && a.reply === b.reply;
}

/** The text a target sends, from the stored widget. */
export function resolveInlineWidgetReply(
  messages: readonly StoreMessage[],
  request: InlineWidgetReplyRequest
): InlineWidgetReplyResolution {
  const widget = messages.find((message) => message.id === request.messageId)?.inlineWidget;
  if (!widget) return { ok: false, error: "no widget with this messageId in this conversation" };
  const { item, reply } = request.target;
  const text = (
    item !== undefined ? widget.items?.[item]?.reply : widget.replies?.[reply ?? -1]
  )?.trim();
  if (!text) return { ok: false, error: "this widget has no reply at that target" };
  if (widget.chosen) {
    return sameTarget(widget.chosen, request.target)
      ? { ok: true, text, alreadyChosen: true }
      : { ok: false, error: "this widget was already answered" };
  }
  return { ok: true, text, alreadyChosen: false };
}

/** Records the answer on the widget's message (a new object — the patch plane upserts it). */
export function withInlineWidgetChoice(
  state: AgentState,
  request: InlineWidgetReplyRequest
): AgentState {
  let changed = false;
  const messages = state.messages.map((message) => {
    if (message.id !== request.messageId || !message.inlineWidget || message.inlineWidget.chosen) {
      return message;
    }
    changed = true;
    return { ...message, inlineWidget: { ...message.inlineWidget, chosen: request.target } };
  });
  return changed ? { ...state, messages } : state;
}

/** One admission per widget target: double clicks and client retries send once. */
export function inlineWidgetReplyAdmissionId(request: InlineWidgetReplyRequest): string {
  const { item, reply } = request.target;
  return `inline-widget:${request.messageId}:${item !== undefined ? `item-${item}` : `reply-${reply}`}`;
}
