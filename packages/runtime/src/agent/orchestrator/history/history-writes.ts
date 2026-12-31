/**
 * Every in-place change to the live history: append, wholesale replacement,
 * dropping a trailing turn, the no-think anchor, image stripping and the
 * provider's prompt size. Each one
 * invalidates the cached request view it made stale.
 */

import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import type { ProviderContinuation } from "../../../provider/provider-continuation.js";
import { stripImageUrlContentBlocks } from "../../../models/vision-serving-capability.js";
import {
  buildNoThinkAnchorMessage,
  isNoThinkAnchorMessage,
  needsNoThinkAnchorAfter,
  shouldUseNoThinkAnchor
} from "../no-think-anchor.js";
import type { ManagedCompactionHost } from "./history-compaction-host.js";
import type { PendingAttachments } from "./history-pending-attachments.js";
import { noteSuccessfulPromptTokens } from "../../turn/history/prompt-compaction-policy.js";
import type { ReasoningDemotionTracker } from "../reasoning-demotion-tracker.js";
import { markPayloadShrinkServed } from "./history-payload-shrink.js";
import type { ServedUserContentState } from "./history-served-user-content.js";

/** The stored messages changed: the next assemble may not reuse the cached request view. */
export function markHistoryChanged(host: ManagedCompactionHost): void {
  host.messageVersion++;
  host.cachedRequestMessages = undefined;
}

export function appendHistoryMessage(
  host: ManagedCompactionHost,
  pending: PendingAttachments,
  message: ProviderMessage,
  continuationSource: (() => ProviderContinuation[] | undefined) | undefined
): void {
  // Only a message carrying model output (calls or reasoning) takes it — a
  // synthetic harness reply (stop text) must not inherit a discarded turn's
  // signed blocks.
  if (
    message.role === "assistant" &&
    !message.continuation &&
    (message.tool_calls?.length || message.reasoning_content)
  ) {
    const continuation = continuationSource?.();
    if (continuation) message = { ...message, continuation };
  }
  host.messages.push(message);
  pending.noteAdded(message);
  if (message.role === "user" || message.role === "assistant") host.semanticTurnClock++;
  markHistoryChanged(host);
}

/**
 * A wholesale replacement (hydration, session switch) is a new conversation
 * as far as the model-bridge epoch is concerned.
 */
export function replaceHistory(
  host: ManagedCompactionHost,
  servedUserContent: ServedUserContentState,
  messages: ProviderMessage[]
): void {
  host.messages = messages;
  host.semanticTurnClock = 0;
  host.lastModelBridgeTurnClock = null;
  host.tokensAtLastStructuralCompaction = undefined;
  host.payloadShrinkBackup = null;
  host.lastProviderPromptTokens = undefined;
  host.historyStructureVersion++;
  markHistoryChanged(host);
  servedUserContent.servedUserContentByIndex.clear();
  servedUserContent.servedUserContentStructureVersion = host.historyStructureVersion;
}

function dropLastMessage(host: ManagedCompactionHost): void {
  host.messages.pop();
  markHistoryChanged(host);
}

export function dropLastAssistantTextTurn(host: ManagedCompactionHost): boolean {
  const last = host.messages[host.messages.length - 1];
  if (!last || last.role !== "assistant" || last.tool_calls?.length) return false;
  dropLastMessage(host);
  return true;
}

/**
 * Qwen no-think anchor: the closed empty thinking block history needs when the
 * model is about to start an assistant turn, or `undefined` when none is due.
 * Request assembly must not duplicate it as a trailing ghost message.
 */
export function dueNoThinkAnchor(
  messages: readonly ProviderMessage[],
  args: { modelId: string; enableThinking: boolean; structuredToolMode: boolean }
): ProviderMessage | undefined {
  if (!shouldUseNoThinkAnchor(args)) return undefined;
  const last = messages[messages.length - 1];
  if (isNoThinkAnchorMessage(last)) return undefined;
  if (!needsNoThinkAnchorAfter(last)) return undefined;
  return buildNoThinkAnchorMessage();
}

/** Remove a trailing no-think anchor before committing the real assistant turn. */
export function dropTrailingNoThinkAnchor(host: ManagedCompactionHost): boolean {
  if (!isNoThinkAnchorMessage(host.messages[host.messages.length - 1])) return false;
  dropLastMessage(host);
  return true;
}

/**
 * Drop pending + in-history `image_url` blocks after the serving stack
 * rejected image input (learn-once vision-serving plane). Next assemble
 * stays text-only so the retry does not re-pay a multimodal prefix break.
 */
export function stripImageAttachments(
  host: ManagedCompactionHost,
  pending: PendingAttachments,
  reason?: string
): boolean {
  const stripped = stripImageUrlContentBlocks(host.messages, reason);
  const hadPending = !pending.isEmpty;
  if (hadPending) pending.clear();
  if (!stripped && !hadPending) return false;
  markHistoryChanged(host);
  return true;
}

/**
 * Record live provider prompt size so the next assemble cannot under-trigger
 * Safety Buffer. Returns the model the observation belongs to.
 */
export function observeProviderPrompt(
  host: ManagedCompactionHost,
  reasoningDemotion: ReasoningDemotionTracker,
  promptTokens: number,
  modelId: string | undefined,
  lastModelId: string | undefined
): string | undefined {
  if (modelId && reasoningDemotion.observeModel(modelId)) {
    host.historyStructureVersion++;
    host.cachedRequestMessages = undefined;
  }
  const model = modelId ? modelId : lastModelId;
  if (!Number.isFinite(promptTokens) || promptTokens <= 0) return model;
  host.lastProviderPromptTokens = Math.floor(promptTokens);
  if (host.payloadShrinkBackup) markPayloadShrinkServed(host);
  // The provider accepted this prompt, so any learned limit BELOW it is stale
  // — a server restart with a larger window must not stay invisible.
  noteSuccessfulPromptTokens(host.lastProviderPromptTokens, modelId ?? lastModelId);
  return model;
}
