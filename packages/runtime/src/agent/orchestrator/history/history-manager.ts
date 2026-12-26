import type { CompactionFacts } from "../compaction-facts.js";
import type {
  ProviderMessage,
  OpenAICompatibleGateway
} from "../../../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "../../../models/provider-types.js";
import type { ProviderContinuation } from "../../../provider/provider-continuation.js";
import type { ImageAttachment, ImageBudgetPolicy } from "../../../image/types.js";
import type { MemoryContextInjector } from "../../../memory/memory-context-injector.js";
import type { AgentEventEmitter } from "../../events.js";
import type { ModelRole } from "../../../models/types.js";
import { stripImageUrlContentBlocks } from "../../../models/vision-serving-capability.js";
import type { ModelSelectionResult } from "../../sub-agent.js";
import type { WarmTurnSurface } from "../../side-call/warm-side-call.js";
import { CompactionWatermark } from "../../compaction-watermark.js";
import {
  noteSuccessfulPromptTokens,
  resolveCompactionPressureTokens
} from "../../turn/history/prompt-compaction-policy.js";
import { prepareControlInjection } from "../../../utils/control-injection.js";
import type { HistoryNoticeOrigin } from "../../context-breakdown.js";
import { notifyHistoryContextRemoved } from "./history-context-removal.js";
import { HistoryPrefixGuard } from "./history-prefix-guard.js";
import { ReasoningDemotionTracker } from "../reasoning-demotion-tracker.js";
import type { PrefixDivergence } from "../prefix-stability-log.js";
import { maybeCompactHistory } from "./history-compaction.js";
import { summarizeRecentHistory } from "./history-summary.js";
import { presentSkillBodyIds, skillBodiesIn } from "../../../skills/skill-history.js";
import {
  createHistoryCompactionHost,
  type ManagedCompactionHost
} from "./history-compaction-host.js";
import { assembleRequestMessages, type RequestAssemblyCache } from "./history-request-assembler.js";
import {
  commitPayloadShrinkAsDurable,
  restoreShrunkPayloadHistory,
  retainRecentMessagesForPayload,
  shrinkMessagesForProviderPayload,
  markPayloadShrinkServed
} from "./history-payload-shrink.js";
import {
  buildNoThinkAnchorMessage,
  isNoThinkAnchorMessage,
  needsNoThinkAnchorAfter,
  shouldUseNoThinkAnchor
} from "../no-think-anchor.js";
import { PendingAttachments } from "./history-pending-attachments.js";
import { createServedUserContentState } from "./history-served-user-content.js";
import { commitPreparedMemoryInjectionToHistory } from "../memory-history-commit.js";

export type {
  CompactionBridgeTurn,
  CompactionProvenance,
  ContextRemovalEvent,
  ContextRemovalKind,
  HistoryCompactionResult
} from "../../turn/history/history-manager-types.js";

import type {
  CompactionProvenance,
  ContextRemovalEvent,
  ContextRemovalKind,
  HistoryCompactionOptions,
  HistoryCompactionResult
} from "../../turn/history/history-manager-types.js";

export class HistoryManager {
  /**
   * Live history state shared with compaction and payload shrink, which mutate
   * it through `HistoryCompactionHost`. `payloadShrinkBackup` exists to fit ONE
   * oversize provider request without destroying stored history: the first
   * shrink op of a run snapshots the full list, `restoreShrunkPayloadHistory`
   * (next submit start) puts the originals back and keeps what was appended
   * since; durable rewrites (`setHistory`, semantic compaction) drop it.
   */
  private readonly host: ManagedCompactionHost;
  private readonly pending = new PendingAttachments();
  /** Which writer a notice in history came from (served content → origin); read by the context breakdown. */
  private readonly noticeOrigins = new Map<string, HistoryNoticeOrigin>();
  private cachedRequestMessagesVersion = -1;
  private cachedRequestSystemPrompt = "";
  /** Last provider-history view plus the raw-history boundary it represented. */
  private lastBuiltRequestMessages: ProviderMessage[] | undefined;
  private lastBuiltRawHistoryLength = 0;
  /**
   * Append-only guard over the stable request prefix (system prompt +
   * history). The ephemeral tail (run controls) is deliberately outside it.
   * Memory injection commits append-only into history, not the tail.
   */
  private readonly prefixGuard = new HistoryPrefixGuard();
  private readonly servedUserContent = createServedUserContentState();
  private readonly compactionWatermark = new CompactionWatermark();
  /**
   * Model behind the last provider observation: the model the calibration
   * plane and reasoning demotion are keyed on.
   */
  private lastProviderModelId: string | undefined;
  /**
   * Effective prompt budget of the latest assemble (tokens). It sizes the aging
   * stubs of the next checkpoint recompute; it is never a rewrite trigger, so a
   * changed window cannot touch an index already served.
   */
  private promptBudgetTokens: number | undefined;
  private readonly reasoningDemotion = new ReasoningDemotionTracker();
  /** Reported when an already-sent message was rewritten in place. */
  onPrefixDivergence: ((divergence: PrefixDivergence) => void) | undefined;
  /**
   * Native provider continuation of the model call that produced the next
   * assistant message (the turn's stream accumulator). Consumed once, so the
   * signed/encrypted state lands on exactly the message it belongs to — every
   * assistant write path inherits it without threading a field through each.
   */
  assistantContinuationSource: (() => ProviderContinuation[] | undefined) | undefined;
  /** The conversation's active skills; a reducer re-seats only their bodies (`skill-history.ts`). */
  activeSkillIdsSource: (() => ReadonlySet<string>) | undefined;
  /** Run facts (write ledger, verification outcomes) every compaction receives. */
  compactionFactsSource: (() => CompactionFacts | Promise<CompactionFacts>) | undefined;
  /** User `PreCompact` hooks, set by bootstrap in code mode. */
  preCompactHookSource: ((trigger: "manual" | "auto") => Promise<void>) | undefined;
  /**
   * Reported when compaction or retention removed content the
   * model could previously see. The orchestrator uses it to clear the guard
   * counters that would otherwise punish the re-read these mechanisms demand.
   */
  onContextRemoved: ((event: ContextRemovalEvent) => void) | undefined;

  private notifyContextRemoved(kind: ContextRemovalKind, reason: string): void {
    notifyHistoryContextRemoved(
      { lastCompactionProvenance: this.host.lastCompactionProvenance },
      kind,
      reason,
      this.onContextRemoved
    );
  }

  constructor(
    private readonly orchestratorId: string,
    private readonly eventEmitter: AgentEventEmitter,
    private readonly gateway: ProviderGateway | OpenAICompatibleGateway,
    private readonly modelForRole: (role: ModelRole) => Promise<ModelSelectionResult>,
    private readonly compactionThreshold: number,
    private readonly imagePolicy?: ImageBudgetPolicy,
    private readonly memoryInjector?: MemoryContextInjector,
    private readonly gatewayForRole?: (
      role: ModelRole
    ) => ProviderGateway | OpenAICompatibleGateway,
    private readonly getWarmTurnSurface?: () => WarmTurnSurface | undefined
  ) {
    this.host = createHistoryCompactionHost({
      orchestratorId,
      eventEmitter,
      gateway,
      modelForRole,
      gatewayForRole,
      compactionWatermark: this.compactionWatermark,
      buildRequestMessages: (prompt) => this.buildRequestMessages(prompt),
      notifyContextRemoved: (kind, reason) => this.notifyContextRemoved(kind, reason),
      compactionFacts: () =>
        this.compactionFactsSource?.() ?? { changedFiles: [], evidenceLines: [] },
      activeSkillIds: () => this.activeSkillIdsSource?.(),
      preCompactHook: async (trigger) => {
        await this.preCompactHookSource?.(trigger);
      }
    });
  }

  private gatewayFor(role: ModelRole): ProviderGateway | OpenAICompatibleGateway {
    return this.gatewayForRole?.(role) ?? this.gateway;
  }

  private get requestCache(): RequestAssemblyCache {
    return {
      cachedRequestMessages: this.host.cachedRequestMessages,
      cachedRequestMessagesVersion: this.cachedRequestMessagesVersion,
      cachedRequestSystemPrompt: this.cachedRequestSystemPrompt,
      cachedRequestContextIdentity: this.host.cachedRequestContextIdentity
    };
  }

  private set requestCache(cache: RequestAssemblyCache) {
    this.host.cachedRequestMessages = cache.cachedRequestMessages;
    this.cachedRequestMessagesVersion = cache.cachedRequestMessagesVersion;
    this.cachedRequestSystemPrompt = cache.cachedRequestSystemPrompt;
    this.host.cachedRequestContextIdentity = cache.cachedRequestContextIdentity;
  }

  getHistory(): ProviderMessage[] {
    return [...this.host.messages];
  }

  /**
   * Last fully assembled history prefix, without rebuilding any cache
   * state. Idle prompt forks run after `run_finish`; they must snapshot the
   * bytes already served rather than re-entering request assembly on a closed
   * submit.
   */
  getLastBuiltRequestMessages(): ProviderMessage[] {
    if (!this.lastBuiltRequestMessages) return [];
    return [
      ...this.lastBuiltRequestMessages.map((message) => ({ ...message })),
      ...this.host.messages.slice(this.lastBuiltRawHistoryLength).map((message) => ({ ...message }))
    ];
  }

  getCompactionProvenance(): CompactionProvenance | null {
    return this.host.lastCompactionProvenance
      ? {
          bridgeFingerprint: this.host.lastCompactionProvenance.bridgeFingerprint,
          replacedRange: [...this.host.lastCompactionProvenance.replacedRange] as [number, number],
          decisions: [...this.host.lastCompactionProvenance.decisions]
        }
      : null;
  }

  setMemorySubmitGated(gated: boolean): void {
    this.memoryInjector?.setSubmitGated(gated);
  }

  commitMemoryInjectionForSubmit(promptBudgetTokens?: number): Promise<boolean> {
    return Promise.resolve(
      commitPreparedMemoryInjectionToHistory({
        memoryInjector: this.memoryInjector,
        addSystemNoticeOnce: (content, options) =>
          this.addSystemNoticeOnce(content, { ...options, origin: "memory" }),
        hasSystemNotice: (content) => this.hasSystemNotice(content),
        promptBudgetTokens
      })
    );
  }

  hasPreparedMemorySubmit(): boolean {
    return this.memoryInjector?.hasPreparedSnapshot() === true;
  }

  async prepareMemorySubmit(
    input: import("../../../memory/memory-context-injector.js").MemorySubmitPrepareInput
  ): Promise<void> {
    await this.memoryInjector?.prepareSubmit(input);
  }

  setHistory(messages: ProviderMessage[]) {
    this.host.messages = messages;
    const kept = new Set(messages.map((message) => message.content));
    for (const content of this.noticeOrigins.keys()) {
      if (!kept.has(content)) this.noticeOrigins.delete(content);
    }
    // A wholesale replacement (hydration, session switch) is a new conversation
    // as far as the model-bridge epoch is concerned.
    this.host.semanticTurnClock = 0;
    this.host.lastModelBridgeTurnClock = null;
    this.host.tokensAtLastStructuralCompaction = undefined;
    this.host.payloadShrinkBackup = null;
    this.host.lastProviderPromptTokens = undefined;
    this.host.messageVersion++;
    this.host.historyStructureVersion++;
    this.host.cachedRequestMessages = undefined;
    this.lastBuiltRequestMessages = undefined;
    this.lastBuiltRawHistoryLength = 0;
    this.servedUserContent.servedUserContentByIndex.clear();
    this.servedUserContent.servedUserContentStructureVersion = this.host.historyStructureVersion;
  }

  /** Invalidate the provider request view at a model/provider/template boundary. */
  setRequestContextIdentity(identity: string): boolean {
    if (identity === this.host.cachedRequestContextIdentity) return false;
    this.host.cachedRequestContextIdentity = identity;
    this.host.cachedRequestMessages = undefined;
    this.cachedRequestMessagesVersion = -1;
    return true;
  }

  setPromptBudgetTokens(tokens: number | undefined): void {
    this.promptBudgetTokens = tokens;
  }

  /** Record live provider prompt size so the next assemble cannot under-trigger Safety Buffer. */
  noteProviderPromptTokens(promptTokens: number, modelId?: string): void {
    if (modelId) {
      if (this.reasoningDemotion.observeModel(modelId)) {
        this.host.historyStructureVersion++;
        this.host.cachedRequestMessages = undefined;
      }
      this.lastProviderModelId = modelId;
    }
    if (!Number.isFinite(promptTokens) || promptTokens <= 0) return;
    this.host.lastProviderPromptTokens = Math.floor(promptTokens);
    if (this.host.payloadShrinkBackup) {
      markPayloadShrinkServed(this.host);
    }
    // The provider accepted this prompt, so any learned limit BELOW it is stale
    // — a server restart with a larger window must not stay invisible.
    noteSuccessfulPromptTokens(
      this.host.lastProviderPromptTokens,
      modelId ?? this.lastProviderModelId
    );
  }

  /** Last provider-reported prompt token count for this stream (if any). */
  getLastProviderPromptTokens(): number | undefined {
    return this.host.lastProviderPromptTokens;
  }

  /** Effective tokens for compaction gates: max(local estimate, last provider actual). */
  resolveCompactionPressureTokens(estimatedPromptTokens: number): number {
    return resolveCompactionPressureTokens(
      estimatedPromptTokens,
      this.host.lastProviderPromptTokens
    );
  }

  restoreShrunkPayloadHistory(): boolean {
    return restoreShrunkPayloadHistory(this.host);
  }

  commitPayloadShrinkAsDurable(): boolean {
    return commitPayloadShrinkAsDurable(this.host);
  }

  retainRecentMessagesForPayload(
    reason: string,
    recentMessages: number,
    options?: { minMessages?: number }
  ): void {
    retainRecentMessagesForPayload(
      this.host,
      reason,
      recentMessages,
      (kind, removalReason) => this.notifyContextRemoved(kind, removalReason),
      options
    );
  }

  shrinkMessagesForProviderPayload(maxCharsPerMessage: number): void {
    shrinkMessagesForProviderPayload(this.host, maxCharsPerMessage, (kind, removalReason) =>
      this.notifyContextRemoved(kind, removalReason)
    );
  }

  addMessage(message: ProviderMessage) {
    // Only a message carrying model output (calls or reasoning) takes it — a
    // synthetic harness reply (stop text) must not inherit a discarded turn's
    // signed blocks.
    if (
      message.role === "assistant" &&
      !message.continuation &&
      (message.tool_calls?.length || message.reasoning_content)
    ) {
      const continuation = this.assistantContinuationSource?.();
      if (continuation) message = { ...message, continuation };
    }
    this.host.messages.push(message);
    this.pending.noteAdded(message);
    if (message.role === "user" || message.role === "assistant") this.host.semanticTurnClock++;
    this.host.messageVersion++;
    this.host.cachedRequestMessages = undefined;
  }

  /**
   * Append a loaded skill's body unless history already carries one for that
   * skill (`skill-history.ts`). Append-only: a body in history is never
   * rewritten, so a skill load or `/` command leaves every served byte alone.
   */
  addSkillBodyOnce(text: string): boolean {
    const spans = skillBodiesIn(text);
    if (spans.length === 0) return false;
    const present = presentSkillBodyIds(this.host.messages);
    if (spans.every((span) => present.has(span.id))) return false;
    this.addMessage({ role: "system", content: text });
    return true;
  }

  /**
   * Append a harness notice unless the identical text is already in history.
   * Returns true when it was appended.
   *
   * The post-write notices (write ledger, auto-verify report,
   * contract map) are CUMULATIVE SNAPSHOTS: each one restates the full current
   * state. Re-appending an unchanged snapshot tells the model nothing it cannot
   * already see and permanently occupies context (a repeated contract map
   * dominates).
   *
   * Deliberately exact-match and append-only: a CHANGED snapshot still appends
   * (the older one stays where the provider already cached it), so the KV prefix
   * is never rewritten. Use `addMessage` for notices that are meant to repeat,
   * such as recovery nudges that re-fire after a repeated failure.
   *
   * `latestOnly` is for state deltas ("folder F attached"): a value that comes
   * back after another one was announced is news again, so only the newest
   * system message counts as "already stated".
   */
  addSystemNoticeOnce(
    content: string,
    options?: { latestOnly?: boolean; origin?: HistoryNoticeOrigin }
  ): boolean {
    // Durable history: wrap as control audience, but no per-submit canary —
    // canaries would break exact-match dedup and rewrite the KV prefix.
    const prepared = prepareControlInjection(content);
    if (options?.origin) this.noticeOrigins.set(prepared, options.origin);
    if (this.hasSystemNotice(content, options)) return false;
    this.addMessage({ role: "system", content: prepared });
    return true;
  }

  /** The writer of a notice as served, when it named itself (`addSystemNoticeOnce` `origin`). */
  noticeOriginOf(content: string): HistoryNoticeOrigin | undefined {
    return this.noticeOrigins.get(content);
  }

  /** The identical notice is already in history (the newest system message only with `latestOnly`). */
  hasSystemNotice(content: string, options?: { latestOnly?: boolean }): boolean {
    const prepared = prepareControlInjection(content);
    for (let i = this.host.messages.length - 1; i >= 0; i--) {
      const msg = this.host.messages[i]!;
      if (msg.role !== "system") continue;
      if (msg.content === prepared) return true;
      if (options?.latestOnly) break;
    }
    return false;
  }

  dropLastAssistantTextTurn(): boolean {
    const last = this.host.messages[this.host.messages.length - 1];
    if (!last || last.role !== "assistant" || last.tool_calls?.length) return false;
    this.host.messages.pop();
    this.host.messageVersion++;
    this.host.cachedRequestMessages = undefined;
    return true;
  }

  /**
   * Qwen no-think anchor: append a closed empty thinking block to history when
   * the model is about to start an assistant turn. Request assembly must not
   * duplicate it as a trailing ghost message.
   */
  ensureNoThinkAnchor(args: {
    modelId: string;
    enableThinking: boolean;
    structuredToolMode: boolean;
  }): boolean {
    if (!shouldUseNoThinkAnchor(args)) return false;
    const last = this.host.messages[this.host.messages.length - 1];
    if (isNoThinkAnchorMessage(last)) return false;
    if (!needsNoThinkAnchorAfter(last)) return false;
    this.addMessage(buildNoThinkAnchorMessage());
    return true;
  }

  /** Remove a trailing no-think anchor before committing the real assistant turn. */
  dropTrailingNoThinkAnchor(): boolean {
    const last = this.host.messages[this.host.messages.length - 1];
    if (!isNoThinkAnchorMessage(last)) return false;
    this.host.messages.pop();
    this.host.messageVersion++;
    this.host.cachedRequestMessages = undefined;
    return true;
  }

  getImagePolicy(): ImageBudgetPolicy | undefined {
    return this.imagePolicy;
  }

  /** The user message just added (or the next one added) becomes the attachments' anchor. */
  addAttachments(attachments: ImageAttachment[]) {
    this.pending.set(attachments, this.host.messages[this.host.messages.length - 1]);
    this.host.messageVersion++;
    this.host.cachedRequestMessages = undefined;
  }

  /**
   * Drop attachments carried over from a previous user turn. Called by the
   * orchestrator at the start of every submit/execute so a stale image never
   * attaches itself to a NEW user message it wasn't sent with.
   */
  clearPendingAttachments() {
    if (this.pending.isEmpty) return;
    this.pending.clear();
    this.host.messageVersion++;
    this.host.cachedRequestMessages = undefined;
  }

  /**
   * Drop pending + in-history `image_url` blocks after the serving stack
   * rejected image input (learn-once vision-serving plane). Next assemble
   * stays text-only so the retry does not re-pay a multimodal prefix break.
   */
  stripImageAttachmentsForTextOnlyServing(): boolean {
    const stripped = stripImageUrlContentBlocks(this.host.messages);
    const hadPending = !this.pending.isEmpty;
    if (hadPending) this.pending.clear();
    if (stripped || hadPending) {
      this.host.messageVersion++;
      this.host.cachedRequestMessages = undefined;
      return true;
    }
    return false;
  }

  getHistoryLength(): number {
    return this.host.messages.length;
  }

  async buildRequestMessages(systemPrompt: string): Promise<ProviderMessage[]> {
    const result = await assembleRequestMessages({
      systemPrompt,
      messageVersion: this.host.messageVersion,
      messages: this.host.messages,
      pendingAttachments: this.pending.attachments,
      ...(this.pending.anchorMessage
        ? { pendingAttachmentsAnchor: this.pending.anchorMessage }
        : {}),
      optimizationCheckpoint: this.host.optimizationCheckpoint,
      historyStructureVersion: this.host.historyStructureVersion,
      promptBudgetTokens: this.promptBudgetTokens,
      lastProviderModelId: this.lastProviderModelId,
      reasoningDemotion: this.reasoningDemotion,
      prefixGuard: this.prefixGuard,
      compactionWatermark: this.compactionWatermark,
      cache: this.requestCache,
      requestContextIdentity: this.host.cachedRequestContextIdentity,
      notifyContextRemoved: (kind, reason) => this.notifyContextRemoved(kind, reason),
      ...(this.imagePolicy !== undefined ? { imagePolicy: this.imagePolicy } : {}),
      ...(this.onPrefixDivergence !== undefined
        ? { onPrefixDivergence: this.onPrefixDivergence }
        : {}),
      servedUserContent: this.servedUserContent
    });
    this.host.optimizationCheckpoint = result.optimizationCheckpoint;
    this.requestCache = result.cache;
    this.lastBuiltRequestMessages = result.messages.map((message) => ({ ...message }));
    this.lastBuiltRawHistoryLength = this.host.messages.length;
    return result.messages;
  }

  async maybeCompactHistory(
    role: ModelRole,
    thresholdTokens = this.compactionThreshold,
    options: HistoryCompactionOptions = {}
  ): Promise<HistoryCompactionResult> {
    return maybeCompactHistory(this.host, role, thresholdTokens, options);
  }

  async getSummary(role: ModelRole): Promise<string> {
    return summarizeRecentHistory({
      messages: this.host.messages,
      role,
      modelForRole: this.modelForRole,
      gateway: this.gatewayFor(role),
      surface: this.getWarmTurnSurface?.()
    });
  }
}
