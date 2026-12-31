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
import type { ModelSelectionResult } from "../../sub-agent.js";
import type { WarmTurnSurface } from "../../side-call/warm-side-call.js";
import { CompactionWatermark } from "../../compaction-watermark.js";
import { resolveCompactionPressureTokens } from "../../turn/history/prompt-compaction-policy.js";
import type { HistoryNoticeOrigin } from "../../context-breakdown.js";
import { notifyHistoryContextRemoved } from "./history-context-removal.js";
import { HistoryPrefixGuard } from "./history-prefix-guard.js";
import { ReasoningDemotionTracker } from "../reasoning-demotion-tracker.js";
import type { PrefixDivergence } from "../prefix-stability-log.js";
import { maybeCompactHistory } from "./history-compaction.js";
import { summarizeRecentHistory } from "./history-summary.js";
import { presentSkillBodyIds, skillBodiesIn } from "../../../skills/skill-history.js";
import {
  compactionProvenanceOf,
  createHistoryCompactionHost,
  type ManagedCompactionHost
} from "./history-compaction-host.js";
import { assembleRequestMessages } from "./history-request-assembler.js";
import { NoticeOrigins, hasSystemNotice } from "./history-notices.js";
import { HistoryRequestView } from "./history-request-view.js";
import {
  commitPayloadShrinkAsDurable,
  restoreShrunkPayloadHistory,
  retainRecentMessagesForPayload,
  shrinkMessagesForProviderPayload
} from "./history-payload-shrink.js";
import {
  appendHistoryMessage,
  dropLastAssistantTextTurn,
  dropTrailingNoThinkAnchor,
  dueNoThinkAnchor,
  markHistoryChanged,
  observeProviderPrompt,
  replaceHistory,
  stripImageAttachments
} from "./history-writes.js";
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
  private readonly notices = new NoticeOrigins();
  private readonly requestView = new HistoryRequestView();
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

  getHistory(): ProviderMessage[] {
    return [...this.host.messages];
  }

  /** The bytes already served plus what was appended since (`HistoryRequestView.lastBuiltMessages`). */
  getLastBuiltRequestMessages(): ProviderMessage[] {
    return this.requestView.lastBuiltMessages(this.host.messages);
  }

  getCompactionProvenance(): CompactionProvenance | null {
    return compactionProvenanceOf(this.host);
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
    this.notices.keepOnly(messages);
    replaceHistory(this.host, this.servedUserContent, messages);
    this.requestView.forgetBuilt();
  }

  /** Invalidate the provider request view at a model/provider/template boundary. */
  setRequestContextIdentity(identity: string): boolean {
    return this.requestView.setContextIdentity(this.host, identity);
  }

  setPromptBudgetTokens(tokens: number | undefined): void {
    this.promptBudgetTokens = tokens;
  }

  /** Record live provider prompt size (`observeProviderPrompt`). */
  noteProviderPromptTokens(promptTokens: number, modelId?: string): void {
    this.lastProviderModelId = observeProviderPrompt(
      this.host,
      this.reasoningDemotion,
      promptTokens,
      modelId,
      this.lastProviderModelId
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
    appendHistoryMessage(this.host, this.pending, message, this.assistantContinuationSource);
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

  /** Append a harness notice unless the identical text is already in history; true when appended. */
  addSystemNoticeOnce(
    content: string,
    options?: { latestOnly?: boolean; origin?: HistoryNoticeOrigin }
  ): boolean {
    const notice = this.notices.noticeToAppend(this.host.messages, content, options);
    if (!notice) return false;
    this.addMessage(notice);
    return true;
  }

  noticeOriginOf(content: string): HistoryNoticeOrigin | undefined {
    return this.notices.of(content);
  }

  hasSystemNotice(content: string, options?: { latestOnly?: boolean }): boolean {
    return hasSystemNotice(this.host.messages, content, options);
  }

  dropLastAssistantTextTurn(): boolean {
    return dropLastAssistantTextTurn(this.host);
  }

  /** Append the Qwen no-think anchor when the model is about to start an assistant turn. */
  ensureNoThinkAnchor(args: {
    modelId: string;
    enableThinking: boolean;
    structuredToolMode: boolean;
  }): boolean {
    const anchor = dueNoThinkAnchor(this.host.messages, args);
    if (!anchor) return false;
    this.addMessage(anchor);
    return true;
  }

  dropTrailingNoThinkAnchor(): boolean {
    return dropTrailingNoThinkAnchor(this.host);
  }

  getImagePolicy(): ImageBudgetPolicy | undefined {
    return this.imagePolicy;
  }

  /** The user message just added (or the next one added) becomes the attachments' anchor. */
  addAttachments(attachments: ImageAttachment[]) {
    this.pending.set(attachments, this.host.messages[this.host.messages.length - 1]);
    markHistoryChanged(this.host);
  }

  /**
   * Drop attachments carried over from a previous user turn. Called by the
   * orchestrator at the start of every submit/execute so a stale image never
   * attaches itself to a NEW user message it wasn't sent with.
   */
  clearPendingAttachments() {
    if (this.pending.isEmpty) return;
    this.pending.clear();
    markHistoryChanged(this.host);
  }

  stripImageAttachments(reason?: string): boolean {
    return stripImageAttachments(this.host, this.pending, reason);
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
      cache: this.requestView.cache(this.host),
      requestContextIdentity: this.host.cachedRequestContextIdentity,
      notifyContextRemoved: (kind, reason) => this.notifyContextRemoved(kind, reason),
      ...(this.imagePolicy !== undefined ? { imagePolicy: this.imagePolicy } : {}),
      ...(this.onPrefixDivergence !== undefined
        ? { onPrefixDivergence: this.onPrefixDivergence }
        : {}),
      servedUserContent: this.servedUserContent
    });
    this.host.optimizationCheckpoint = result.optimizationCheckpoint;
    this.requestView.store(this.host, result.cache, result.messages);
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
      gateway: this.gatewayForRole?.(role) ?? this.gateway,
      surface: this.getWarmTurnSurface?.()
    });
  }
}
