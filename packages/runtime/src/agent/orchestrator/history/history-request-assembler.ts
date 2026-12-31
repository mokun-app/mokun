/** Request-view assembly for HistoryManager (`buildRequestMessages`). */
import { renderDerivedContextNotices } from "../../../provider/history-message-sanitizer.js";
import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import type { ImageAttachment, ImageBudgetPolicy } from "../../../image/types.js";
import type { CompactionWatermark } from "../../compaction-watermark.js";
import { demoteReasoningInMessages } from "../../dialect/demoted-thinking.js";
import {
  resolveOptimizationCheckpoint,
  type HistoryOptimizationCheckpoint
} from "../../turn/history/history-aging-policy.js";
import {
  injectPendingAttachments,
  resolveAttachmentTargetIndex
} from "./history-attachment-injection.js";
import {
  findLastUserIndex,
  noteServedUserContent,
  restoreServedUserContentInHistory,
  resetServedUserContentForStructure,
  type ServedUserContentState
} from "./history-served-user-content.js";
import {
  scrubMessageContent,
  sanitizeProviderMessageSequence
} from "../../../provider/history-message-sanitizer.js";
import { ageServedImages } from "./history-image-aging.js";
import { hostImageLimits } from "../../../provider/host-image-limits.js";
import type { ProviderGateway } from "../../../models/provider-types.js";
import type { HistoryPrefixGuard } from "./history-prefix-guard.js";
import type { ReasoningDemotionTracker } from "../reasoning-demotion-tracker.js";
import type { PrefixDivergence } from "../prefix-stability-log.js";
import {
  HISTORY_OPTIMIZATION_EPOCH_TURNS,
  type ContextRemovalKind
} from "../../turn/history/history-manager-types.js";

export interface RequestAssemblyCache {
  cachedRequestMessages: ProviderMessage[] | undefined;
  cachedRequestMessagesVersion: number;
  cachedRequestSystemPrompt: string;
  cachedRequestContextIdentity: string;
}

export interface RequestAssemblyInput {
  systemPrompt: string;
  messageVersion: number;
  messages: ProviderMessage[];
  pendingAttachments: ImageAttachment[];
  /** The user message the pending attachments were sent with (see `addAttachments`). */
  pendingAttachmentsAnchor?: ProviderMessage | undefined;
  imagePolicy?: ImageBudgetPolicy;
  /** Who serves the request: its host bounds the images one request may carry. */
  gateway?: Pick<ProviderGateway, "getEndpointUrl" | "getProviderIdentity"> | undefined;
  optimizationCheckpoint: HistoryOptimizationCheckpoint | null;
  historyStructureVersion: number;
  /** Effective prompt budget (tokens) the aging stubs are sized against; unknown = default window. */
  promptBudgetTokens?: number | undefined;
  lastProviderModelId: string | undefined;
  reasoningDemotion: ReasoningDemotionTracker;
  prefixGuard: HistoryPrefixGuard;
  compactionWatermark: CompactionWatermark;
  cache: RequestAssemblyCache;
  requestContextIdentity: string;
  onPrefixDivergence?: ((divergence: PrefixDivergence) => void) | undefined;
  notifyContextRemoved: (kind: ContextRemovalKind, reason: string) => void;
  servedUserContent: ServedUserContentState;
}

export interface RequestAssemblyResult {
  messages: ProviderMessage[];
  optimizationCheckpoint: HistoryOptimizationCheckpoint | null;
  cache: RequestAssemblyCache;
}

function recordCompactionWatermark(
  input: RequestAssemblyInput,
  historyCopy: readonly ProviderMessage[]
): void {
  input.compactionWatermark.validate(input.messages);
  for (let i = 0; i < historyCopy.length; i++) {
    input.compactionWatermark.recordVerbatim(i, historyCopy[i]!);
  }
}

/** Freeze the user body just served, then age old images out of the frozen bodies. */
function freezeServedUserContent(
  input: RequestAssemblyInput,
  historyCopy: ProviderMessage[],
  attachedIdx: number
): void {
  const servedIdx = attachedIdx >= 0 ? attachedIdx : findLastUserIndex(historyCopy);
  const served = servedIdx >= 0 ? historyCopy[servedIdx]?.content : undefined;
  if (served !== undefined) noteServedUserContent(input.servedUserContent, servedIdx, served);
  ageServedImages(
    historyCopy,
    input.servedUserContent,
    [attachedIdx, findLastUserIndex(historyCopy)],
    input.notifyContextRemoved,
    hostImageLimits(input.gateway?.getProviderIdentity?.(), input.gateway?.getEndpointUrl?.())
  );
}

/** The previous view, when history, system prompt and context identity are unchanged. */
function cachedAssembly(input: RequestAssemblyInput): RequestAssemblyResult | undefined {
  // Return cached result if history hasn't changed.
  if (
    input.messageVersion === input.cache.cachedRequestMessagesVersion &&
    input.cache.cachedRequestSystemPrompt === input.systemPrompt &&
    input.cache.cachedRequestContextIdentity === input.requestContextIdentity &&
    input.cache.cachedRequestMessages
  ) {
    return {
      messages: input.cache.cachedRequestMessages.map((msg) => ({ ...msg })),
      optimizationCheckpoint: input.optimizationCheckpoint,
      cache: input.cache
    };
  }
  return undefined;
}

/** The history as this request starts from it: scrubbed, served bytes restored, aged per epoch. */
function prepareHistoryCopy(input: RequestAssemblyInput): {
  historyCopy: ProviderMessage[];
  optimizationCheckpoint: HistoryOptimizationCheckpoint | null;
} {
  // Shallow copy with selective deep clone of mutable fields only.
  // Avoids full JSON.parse/stringify round-trip which is O(n) but with high constant factor.
  const historyCopy = input.messages.map((msg) => scrubMessageContent({ ...msg }));

  // Aging / dedup / large-result pruning, epoch-gated for prefix stability.
  resetServedUserContentForStructure(input.servedUserContent, input.historyStructureVersion);
  restoreServedUserContentInHistory(historyCopy, input.servedUserContent);

  const optimizationCheckpoint = resolveOptimizationCheckpoint(
    historyCopy,
    input.optimizationCheckpoint,
    input.historyStructureVersion,
    HISTORY_OPTIMIZATION_EPOCH_TURNS,
    input.promptBudgetTokens
  );

  return { historyCopy, optimizationCheckpoint };
}

/** Sanitized and (if active) reasoning-demoted history, pinned to the bytes already served. */
function pinServedHistory(
  input: RequestAssemblyInput,
  historyCopy: ProviderMessage[]
): ReturnType<HistoryPrefixGuard["apply"]> {
  const sanitizedHistory = sanitizeProviderMessageSequence(historyCopy);
  const demotedHistory =
    input.reasoningDemotion.active && input.lastProviderModelId
      ? demoteReasoningInMessages(sanitizedHistory, input.lastProviderModelId)
      : sanitizedHistory;
  // Append-only enforcement over the HISTORY region only — the system prompt
  // (before) and the ephemeral tail (after) are outside it on purpose: both
  // are SUPPOSED to change between submits, and the tail's index shifts as
  // history grows, so index-wise pinning there would compare unrelated
  // messages. Which rewrites count as sanctioned lives in the guard.
  const pinned = input.prefixGuard.apply(
    demotedHistory.map((message) => ({ ...message })),
    {
      structureVersion: input.historyStructureVersion,
      attachmentKey: `${input.pendingAttachments.map((a) => a.id).join(",")}#${input.servedUserContent.imageAgingEpoch}`
    }
  );
  if (pinned.divergence) input.onPrefixDivergence?.(pinned.divergence);
  return pinned;
}

export async function assembleRequestMessages(
  input: RequestAssemblyInput
): Promise<RequestAssemblyResult> {
  const cached = cachedAssembly(input);
  if (cached) return cached;

  const requestMessages: ProviderMessage[] = [];

  // The main system prompt goes FIRST. It is the most stable part of the
  // request, and llama.cpp / LM Studio reuse the KV cache only for an
  // unchanged prompt prefix — putting anything mutable in front of it would
  // force a full re-prefill of the entire conversation whenever it changes.
  //
  // No vision hint injected into the system prompt.
  // Vision-capable models natively detect and process image_url content blocks.
  // Adding hints causes text-only models to explicitly claim they lack vision
  // (because they see the instruction but cannot find a processable image).
  requestMessages.push({ role: "system", content: input.systemPrompt });

  // Submit-stable memory is committed append-only into history by
  // memory-history-commit.ts. It must not be re-served from this volatile tail:
  // doing so would move changing bytes in front of the tools and break prefix
  // reuse on every turn.

  const { historyCopy, optimizationCheckpoint } = prepareHistoryCopy(input);

  // NOTE: pendingAttachments are intentionally NOT cleared after injection.
  // The orchestrator rebuilds the request messages several times before the
  // provider call (post-compaction rebuild, payload-too-large recompute)
  // and on every subsequent tool-loop turn — clearing after the first
  // build made any rebuild silently lose the image (the model then claims
  // it cannot see attachments; hits long sessions where compaction runs).
  // Attachments persist for the whole run (byte-identical merge each
  // build, so the KV prefix stays stable) and are cleared when the next
  // user turn starts (orchestrator calls clearPendingAttachments) or the
  // session resets. They merge into the user message they were sent with —
  // never into a message the user steered in mid-run.
  const attachedIdx = await injectPendingAttachments(
    historyCopy,
    input.pendingAttachments,
    input.imagePolicy,
    input.pendingAttachments.length > 0
      ? resolveAttachmentTargetIndex(input.messages, input.pendingAttachmentsAnchor)
      : undefined
  );
  freezeServedUserContent(input, historyCopy, attachedIdx);

  const pinned = pinServedHistory(input, historyCopy);
  // Derived-context notices render the same bytes for every consumer of this
  // view — the live request, the compaction bridge and every warm side call —
  // so a side call extends the served prefix instead of diverging at the
  // first notice (request-prefix-stability.inventory.test.ts).
  requestMessages.push(...renderDerivedContextNotices(pinned.messages));
  // Memory injection commits append-only into history at submit start.
  // Do not re-serve it in the ephemeral tail — RoPE would re-prefill the
  // block at a new position on every tool-loop turn.

  recordCompactionWatermark(input, historyCopy);
  // Cache the result for future calls.
  const cache: RequestAssemblyCache = {
    cachedRequestMessages: requestMessages.map((msg) => ({ ...msg })),
    cachedRequestMessagesVersion: input.messageVersion,
    cachedRequestSystemPrompt: input.systemPrompt,
    cachedRequestContextIdentity: input.requestContextIdentity
  };

  return {
    messages: requestMessages,
    optimizationCheckpoint,
    cache
  };
}
