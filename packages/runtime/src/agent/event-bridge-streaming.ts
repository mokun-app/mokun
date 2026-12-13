/**
 * Streamed text and reasoning for `AgentEventBridge`: the throttled flush into
 * the store's live fields, the assistant stub reserved before tool
 * placeholders, and the commit of a visible partial turn. The buffers live on
 * the bridge; these functions are the only writers of its timers.
 */
import type { AgentEventBridge } from "./agent-event-bridge.js";
import type { ContentAgentEvent } from "./events.js";
import { recordChannelResidue } from "./formatters/channel-markup-soak.js";
import { liveReasoningRailPreviewFromSanitized } from "./live-reasoning-rail.js";
import { presentStreamingToolCalls } from "./event-bridge-streaming-tools.js";
import {
  buildThinkingPresentation,
  sanitizeUserVisibleAssistantText
} from "./presentation/index.js";

/** Keep runtime pushes close to display cadence; the client does the visual pacing. @provenance design */
const STREAMING_UI_THROTTLE_MS = 50;

/**
 * Note when stripped output STILL contains channel markup — that means this
 * side is incomplete and the client copy is still load-bearing. Fire-and-forget;
 * diagnostics never delay the stream.
 *
 * Log: `evidence-diff.log` in the project state dir (`projectStateDir`), on unless `MOKUN_CHANNEL_SOAK=off`.
 */
function recordChannelSoak(
  bridge: AgentEventBridge,
  field: "streamingText" | "streamingReasoning",
  text: string
): void {
  if (!bridge.workspaceRoot) return;
  void recordChannelResidue(bridge.workspaceRoot, field, text);
}

function doFlushStreaming(bridge: AgentEventBridge): void {
  let flushed = false;
  // Reasoning before content: a same-flush pair must not completeThinking()
  // then immediately upsert a new thought (Thought ↔ Thinking flicker).
  if (bridge.pendingStreamingReasoning !== null) {
    const { text: cleaned, soakText } = bridge.displaySanitizer.reasoningForDisplay(
      bridge.pendingStreamingReasoning
    );
    if (soakText !== null) recordChannelSoak(bridge, "streamingReasoning", soakText);
    // The running thought's whole body on streamingReasoning (wire: append deltas) —
    // its own text, not the call's cumulative stream, which repeats the finished
    // thoughts under it. Short tail only on the rail step so liveTurnDelta stays
    // cheap. Never patch the assistant stub here — that forced messagesDelta +
    // historyEpoch rebuilds every ~50 ms.
    if (cleaned) {
      const own = bridge.liveTurnTracker.openThoughtBody(cleaned);
      bridge.store.setStreamingReasoning(own);
      const rail = liveReasoningRailPreviewFromSanitized(own || cleaned);
      bridge.syncLiveTurnPresentation(bridge.liveTurnTracker.upsertThinking(rail, cleaned));
    }
    bridge.pendingStreamingReasoning = null;
    flushed = true;
  }
  if (flushPendingStreamingContent(bridge)) flushed = true;
  // Only stamp real flushes — empty flushes (turn boundaries) must not
  // open a throttle window that delays the first delta of the next turn.
  if (flushed) {
    bridge.lastStreamingUpdate = Date.now();
  }
}

/**
 * Writes the throttled content to `streamingText`; false when none waited.
 * The turn end calls it before committing: subscribers that follow the live
 * stream (talk speaks `streamingText`) must see its last delta, not only the
 * committed message.
 */
export function flushPendingStreamingContent(bridge: AgentEventBridge): boolean {
  if (bridge.pendingStreamingContent === null) return false;
  // Channel markup is stripped here, and the client strips it again
  // (idempotent) until the soak proves this side is complete.
  // Remote markdown images never auto-load mid-stream either (exfil guard).
  const { text: content, soakText } = bridge.displaySanitizer.contentForDisplay(
    bridge.pendingStreamingContent
  );
  bridge.store.setStreamingText(content);
  if (soakText !== null) recordChannelSoak(bridge, "streamingText", soakText);
  bridge.pendingStreamingContent = null;
  // Visible answer tokens end the thinking phase — leave Thinking green,
  // not spinning above the prose that follows.
  if (content.trim().length > 0) {
    bridge.liveTurnTracker.completeThinking();
    bridge.syncLiveTurnPresentation();
  }
  return true;
}

export function flushStreamingUpdates(bridge: AgentEventBridge): void {
  const now = Date.now();

  // If we have a timer pending, let it handle the update
  if (bridge.streamingTimer) return;

  // If enough time has passed, flush immediately
  if (now - bridge.lastStreamingUpdate >= STREAMING_UI_THROTTLE_MS) {
    doFlushStreaming(bridge);
    return;
  }

  // Otherwise, schedule a flush after the remaining time
  const delay = STREAMING_UI_THROTTLE_MS - (now - bridge.lastStreamingUpdate);
  bridge.streamingTimer = setTimeout(() => {
    bridge.streamingTimer = null;
    doFlushStreaming(bridge);
  }, delay);
}

/** Sanitize + clear the full reasoning accumulator for a one-shot commit. */
function consumeFullStreamingReasoningForCommit(bridge: AgentEventBridge): string | undefined {
  const raw =
    bridge.fullStreamingReasoning ??
    bridge.pendingStreamingReasoning ??
    bridge.store.getState().streamingReasoning;
  bridge.fullStreamingReasoning = null;
  if (!raw?.trim()) return undefined;
  const cleaned = sanitizeUserVisibleAssistantText(raw).trim();
  return cleaned || undefined;
}

export function hasVisibleStreamingTurn(bridge: AgentEventBridge): boolean {
  const state = bridge.store.getState();
  return [
    bridge.pendingStreamingContent,
    bridge.pendingStreamingReasoning,
    state.streamingText,
    state.streamingReasoning
  ].some((part) => typeof part === "string" && part.trim().length > 0);
}

export function preserveVisibleStreamingTurn(bridge: AgentEventBridge): void {
  const shouldPreserve = hasVisibleStreamingTurn(bridge);
  bridge.clearStreamingTimer();
  doFlushStreaming(bridge);
  bridge.pendingStreamingContent = null;
  bridge.pendingStreamingReasoning = null;
  const stubId = bridge.openTurnAssistantId;
  bridge.openTurnAssistantId = null;
  if (stubId) {
    // The reserved stub already anchors this turn in the transcript — fold
    // the streamed text into it instead of committing a duplicate message.
    const streamedText = bridge.store.getState().streamingText ?? "";
    const stubReasoning = consumeFullStreamingReasoningForCommit(bridge);
    bridge.store.patchAssistantMessage(stubId, {
      ...(streamedText.trim().length > 0 ? { text: streamedText } : {}),
      ...(stubReasoning ? { reasoning: stubReasoning } : {})
    });
    bridge.store.setStreamingText(null);
    bridge.store.setStreamingReasoning(null);
    return;
  }
  if (shouldPreserve) {
    bridge.store.preserveDiscardedAssistantMessage(consumeFullStreamingReasoningForCommit(bridge));
  } else {
    bridge.store.setStreamingText(null);
    bridge.store.setStreamingReasoning(null);
  }
  bridge.fullStreamingReasoning = null;
}

export function ensureTurnAssistantStubBeforeTools(bridge: AgentEventBridge): void {
  if (bridge.openTurnAssistantId) return;
  // Text stays owned by streamingText until turn_ended finalizes the stub —
  // committing the streamed prefix here would render the same text twice
  // (frozen in the timeline and live in the streaming row).
  bridge.pendingStreamingReasoning = null;
  const stubReasoning = consumeFullStreamingReasoningForCommit(bridge);
  const own = stubReasoning ? bridge.liveTurnTracker.openThoughtBody(stubReasoning) : "";
  const rail = stubReasoning
    ? liveReasoningRailPreviewFromSanitized(own || stubReasoning)
    : undefined;
  if (stubReasoning) {
    // The live field carries the running thought's own body; rail step stays short.
    bridge.store.setStreamingReasoning(own);
  }
  if (rail) {
    bridge.syncLiveTurnPresentation(bridge.liveTurnTracker.upsertThinking(rail, stubReasoning));
  }
  // Commit reasoning once onto the stub (expandable). Subsequent thinking
  // tokens update streamingReasoning (append on the wire) + the short rail
  // preview — not messages / historyEpoch.
  const thinkingPresentation = rail
    ? buildThinkingPresentation({ reasoningPreview: rail, phase: "running" })
    : undefined;
  bridge.openTurnAssistantId = bridge.store.commitStreamingTurnStub(
    "",
    stubReasoning,
    "main",
    thinkingPresentation
  );
}

/** Drop live reasoning buffers (turn end / discard). */
export function clearStreamingReasoningBuffers(bridge: AgentEventBridge): void {
  bridge.fullStreamingReasoning = null;
  bridge.pendingStreamingReasoning = null;
}

export function handleContentEvent(
  bridge: AgentEventBridge,
  contentEvent: ContentAgentEvent
): void {
  // Reasoning before tool placeholders: same content event often carries
  // both, and the stub must capture reasoning once before tools land.
  if (contentEvent.reasoningContent) {
    bridge.fullStreamingReasoning = contentEvent.reasoningContent;
    bridge.pendingStreamingReasoning = contentEvent.reasoningContent;
    flushStreamingUpdates(bridge);
  }
  presentStreamingToolCalls(bridge, contentEvent.toolCalls);
  if (contentEvent.content) {
    // Throttle streaming text updates to reduce re-renders.
    // Strip XML tool call markup before display — local models (Qwen3 etc.)
    // emit these inline and they should never be shown as raw text.
    bridge.pendingStreamingContent = bridge.displaySanitizer.stripContentMarkup(
      contentEvent.content
    );
    flushStreamingUpdates(bridge);
  }
}
