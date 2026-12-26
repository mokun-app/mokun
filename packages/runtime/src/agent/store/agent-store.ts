import type { TodoItem } from "../../tools/todo.js";
import type { SubmitUntrustedInput } from "../provenance/untrusted-content-ledger.js";
import type { ToolCallTransition } from "../tool-call-record.js";
import type { RecoveryEvent } from "../orchestrator/recovery/recovery-engine.js";
import type { GuardDecision } from "../policy/types.js";
import type { ToolOutcomePresentation } from "../airlock/types.js";
import type {
  LiveTurnPresentation,
  MessagePresentation,
  SubAgentRunPresentation
} from "../../contracts/presentation-types.js";
import { createInitialAgentState } from "./agent-store-initial-state.js";
import {
  setCompactingActivityState,
  setGenerationOutcomeState,
  setSuspendedGenerationPhaseState,
  setTelemetryState
} from "./agent-store-generation-reducers.js";
import {
  addSubAgentState,
  updateSubAgentCurrentActionState,
  updateSubAgentStatusState
} from "./agent-store-subagent-reducers.js";
import {
  applyToolCallLifecycleState,
  clearToolCallLifecycleLogState,
  clearToolCallRecordsState,
  recordHarnessPolicyDecisionState,
  recordHarnessRecoveryState,
  recordHarnessToolOutcomeState,
  reprojectToolCallRecordsState
} from "./agent-store-harness-reducers.js";
import { beginSessionState, maxMessageOrder } from "./agent-store-session-reducers.js";
import { applyCompactionChange, type CompactionChange } from "./agent-store-compaction-reducers.js";
import type { MainModelPick } from "../../models/role-provider-policy.js";
import type { ProviderFailureKind } from "../../provider/provider-error-copy.js";
import {
  applyAssistantMessageState,
  applySystemMessageState,
  updateSubAgentRunState,
  applyToolMessageState,
  applySteeredUserMessageState,
  applyUserMessageState,
  commitStreamingTurnStubState,
  discardAssistantMessageState,
  discardLastAssistantMessageState,
  finalizeAssistantMessageState,
  finishLiveTurnPresentationState,
  patchAssistantMessageState,
  setRequestTitlesState,
  preserveDiscardedAssistantMessageState,
  updateToolPresentationByCallIdState,
  type AssistantCommitPresentation
} from "./agent-store-message-reducers.js";

// Re-exported for the public API (`index.ts`); the shapes live in `contracts/`.
export type {
  ActiveSkillSnapshot,
  AgentState,
  ComposerQueueState,
  GenerationPhase,
  InlineWidgetKind,
  MessageCitation,
  PendingUserInputOption,
  PendingUserInputResolution,
  PendingUserInputStep,
  PendingUserInputStepAnswer,
  ProviderHealth,
  StateListener,
  StoreAttachment,
  StoreDocumentAttachment,
  SubAgentInfo,
  SubAgentStatus,
  SubAgentType
} from "../../contracts/agent-state.js";
export type {
  InlineWidget,
  InlineWidgetChoice,
  InlineWidgetColumn,
  InlineWidgetItem,
  InlineWidgetMetric,
  SessionMessageOrigin,
  StoreMessage,
  StoreMessageAudience,
  StoreRole
} from "../../contracts/store-message.js";
import type {
  AgentState,
  GenerationPhase,
  MessageCitation,
  StateListener,
  StoreDocumentAttachment,
  SubAgentInfo
} from "../../contracts/agent-state.js";
import type {
  InlineWidget,
  SessionMessageOrigin,
  StoreMessage
} from "../../contracts/store-message.js";
import type { NoticeArgsByKind, NoticeKind } from "../../contracts/agent-state.js";
import type { StoreMessageAudience } from "../../contracts/store-message.js";
import { renderNoticeText, splitNoticeArgs } from "../../display-catalog/notices.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import type { SubmitTopic } from "../presentation/submit-topic.js";
import { BASE_DISPLAY_LOCALE } from "../../utils/display-locale.js";

/**
 * A lightweight reactive store for the agent state.
 * Allows decoupling the core orchestration loop from client surfaces.
 */
export class AgentStore {
  private state: AgentState;
  private listeners: Set<StateListener> = new Set();
  private messageOrderCounter = 0;

  constructor(initialState: Partial<AgentState> = {}) {
    this.state = { ...createInitialAgentState(), ...initialState };
  }

  public getState(): AgentState {
    return this.state;
  }

  public setState(updater: (prev: AgentState) => AgentState): void {
    const nextState = updater(this.state);
    if (nextState !== this.state) {
      this.state = nextState;
      this.emit();
    }
  }

  public subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  // --- Helpers for updating specific parts of the state ---

  public resetMessageCounter(value: number): void {
    this.messageOrderCounter = value;
  }

  /**
   * Point the store at a different chat: adopt its transcript and clear every
   * session-scoped field (see `beginSessionState`). The single entry point for
   * create / switch / restore — callers must not hand-roll the reset.
   */
  public beginSession(args: {
    sessionId: string;
    /**
     * The entered chat's composer pick. `null` keeps the store's current pick
     * (hosts without settings, e.g. the headless loadSession fallback).
     */
    modelPick: MainModelPick | null;
    messages?: StoreMessage[];
    todos?: TodoItem[];
    activeTodoObligationEpochId?: string | null;
  }): void {
    const messages = args.messages ?? [];
    this.resetMessageCounter(maxMessageOrder(messages));
    this.setState((prev) =>
      beginSessionState(prev, {
        sessionId: args.sessionId,
        modelPick: args.modelPick,
        messages,
        todos: args.todos ?? [],
        activeTodoObligationEpochId: args.activeTodoObligationEpochId ?? null
      })
    );
  }

  private nextMessageMeta(): { id: string; order: number; createdAt: number } {
    this.messageOrderCounter += 1;
    const createdAt = Date.now();
    return {
      id: `msg_${createdAt}_${this.messageOrderCounter}`,
      order: this.messageOrderCounter,
      createdAt
    };
  }

  public applyUserMessage(
    text: string,
    attachmentPaths?: string[],
    documentAttachments?: StoreDocumentAttachment[],
    checkpointRunId?: string,
    origin?: { fromSession?: SessionMessageOrigin; untrustedInput?: SubmitUntrustedInput }
  ): void {
    const meta = this.nextMessageMeta();
    this.setState((prev) =>
      applyUserMessageState(
        prev,
        meta,
        text,
        attachmentPaths,
        documentAttachments,
        checkpointRunId,
        origin
      )
    );
  }

  /**
   * Insert a steered user message into a running turn without resetting it
   * (see `applySteeredUserMessageState`). `split` moves the pre-steer rail onto
   * the assistant above the new bubble in the same update.
   */
  public applySteeredUserMessage(
    text: string,
    split?: { assistantId: string; turnPresentation: LiveTurnPresentation },
    fromSession?: SessionMessageOrigin
  ): void {
    const meta = this.nextMessageMeta();
    this.setState((prev) => applySteeredUserMessageState(prev, meta, text, split, fromSession));
  }

  /**
   * Reserve an assistant message before tool placeholders stream in so transcript
   * order stays reasoning → tools (not tools → reasoning).
   */
  public commitStreamingTurnStub(
    text: string,
    reasoning: string | undefined,
    agentId = "main",
    presentation?: MessagePresentation
  ): string {
    const meta = this.nextMessageMeta();
    this.setState((prev) =>
      commitStreamingTurnStubState(prev, meta, text, reasoning, agentId, presentation)
    );
    return meta.id;
  }

  public patchAssistantMessage(
    id: string,
    patch: {
      text?: string;
      reasoning?: string;
      presentation?: MessagePresentation;
      turnPresentation?: LiveTurnPresentation;
    }
  ): void {
    this.setState((prev) => patchAssistantMessageState(prev, id, patch));
  }

  public setRequestTitles(titles: ReadonlyMap<string, string>): void {
    this.setState((prev) => setRequestTitlesState(prev, titles));
  }

  public finalizeAssistantMessage(
    messageId: string,
    text: string,
    agentId?: string,
    reasoning?: string,
    toolCalls?: Array<{
      id: string;
      type: "function";
      function: { name: string; arguments: string };
    }>,
    presentation?: AssistantCommitPresentation
  ): void {
    this.setState((prev) =>
      finalizeAssistantMessageState(
        prev,
        messageId,
        text,
        agentId,
        reasoning,
        toolCalls,
        presentation
      )
    );
  }

  public applyAssistantMessage(
    text: string,
    agentId?: string,
    reasoning?: string,
    toolCalls?: Array<{
      id: string;
      type: "function";
      function: { name: string; arguments: string };
    }>,
    presentation?: AssistantCommitPresentation
  ): string {
    const meta = this.nextMessageMeta();
    this.setState((prev) =>
      applyAssistantMessageState(prev, meta, text, agentId, reasoning, toolCalls, presentation)
    );
    return meta.id;
  }

  public discardLastAssistantMessage(): void {
    this.setState(discardLastAssistantMessageState);
  }

  public discardAssistantMessage(messageId: string): void {
    this.setState((prev) => discardAssistantMessageState(prev, messageId));
  }

  /** `reasoning` is the cumulative text of the call; the store field holds only the open thought. */
  public preserveDiscardedAssistantMessage(reasoning?: string): string | null {
    // The message-order counter only advances when the streamed text/reasoning
    // is actually visible — mirrors the previous inline lazy-eval behavior.
    const current = this.getState();
    const shouldCommitStreaming =
      (current.streamingText ?? "").trim().length > 0 ||
      (reasoning ?? current.streamingReasoning ?? "").trim().length > 0;
    const meta = shouldCommitStreaming ? this.nextMessageMeta() : undefined;
    this.setState((prev) => preserveDiscardedAssistantMessageState(prev, meta, reasoning));
    return meta?.id ?? null;
  }

  /** A plain system message without a notice kind (harness lines, legacy callers). */
  public applySystemMessage(text: string, audience?: StoreMessageAudience): void {
    const meta = this.nextMessageMeta();
    this.setState((prev) => applySystemMessageState(prev, meta, text, audience));
  }

  /**
   * A client-visible notice: stored with its kind and args, its text rendered by
   * the display catalog in the base language — clients see it in their own.
   */
  public applyNotice<K extends NoticeKind>(
    kind: K,
    args: NoticeArgsByKind[K],
    audience?: StoreMessageAudience,
    modelText?: string
  ): void {
    const { scalars, phrases } = splitNoticeArgs(args);
    const text = renderNoticeText(BASE_DISPLAY_LOCALE, kind, { ...scalars, ...phrases }) ?? "";
    const meta = this.nextMessageMeta();
    this.setState((prev) =>
      applySystemMessageState(
        prev,
        meta,
        text,
        audience,
        undefined,
        {
          kind,
          args: scalars,
          ...(Object.keys(phrases).length > 0 ? { phrases } : {})
        },
        modelText
      )
    );
  }

  public applyToolMessage(
    text: string,
    toolName?: string,
    toolCallId?: string,
    citations?: MessageCitation[],
    inlineWidget?: InlineWidget,
    toolOutcome?: ToolOutcomePresentation,
    presentation?: MessagePresentation,
    modelText?: string
  ): void {
    const meta = this.nextMessageMeta();
    this.setState((prev) =>
      applyToolMessageState(
        prev,
        meta,
        text,
        toolName,
        toolCallId,
        citations,
        inlineWidget,
        toolOutcome,
        presentation,
        modelText
      )
    );
  }

  public addSubAgent(
    info: Omit<SubAgentInfo, "status"> & { status?: SubAgentInfo["status"] }
  ): void {
    this.setState((prev) => addSubAgentState(prev, info));
  }

  public updateSubAgentStatus(id: string, status: SubAgentInfo["status"]): void {
    this.setState((prev) => updateSubAgentStatusState(prev, id, status));
  }

  /** Roster `currentAction` by agent id; `undefined` clears it (run finished). */
  public updateSubAgentCurrentAction(id: string, currentAction: string | undefined): void {
    this.setState((prev) => updateSubAgentCurrentActionState(prev, id, currentAction));
  }

  /** Start notice of a sub-agent run, carrying its structured run record. */
  public applySubAgentRunNotice(text: string, run: SubAgentRunPresentation): void {
    const meta = this.nextMessageMeta();
    this.setState((prev) => applySystemMessageState(prev, meta, text, undefined, run));
  }

  /** Update the open run of `agentId` in place (no-op once it finished). */
  public updateSubAgentRun(
    agentId: string,
    update: (run: SubAgentRunPresentation) => SubAgentRunPresentation
  ): void {
    this.setState((prev) => updateSubAgentRunState(prev, agentId, update));
  }

  /** Open, complete or settle the compaction checkpoint row. */
  public applyCompaction(change: CompactionChange): void {
    const meta = this.nextMessageMeta();
    this.setState((prev) => applyCompactionChange(prev, meta, change));
  }

  public applyTodoUpdate(todos: TodoItem[]): void {
    this.setState((prev) => ({ ...prev, todos }));
  }

  public applyTodoObligationEpoch(activeTodoObligationEpochId: string, todos?: TodoItem[]): void {
    this.setState((prev) => ({
      ...prev,
      activeTodoObligationEpochId,
      ...(todos ? { todos } : {})
    }));
  }

  public setPendingPermission(permission: AgentState["pendingPermission"]): void {
    this.setState((prev) => ({ ...prev, pendingPermission: permission }));
  }

  public clearPendingPermission(): void {
    this.setState((prev) => ({ ...prev, pendingPermission: undefined }));
  }

  public setPendingUserInput(input: AgentState["pendingUserInput"]): void {
    this.setState((prev) => ({ ...prev, pendingUserInput: input }));
  }

  public clearPendingUserInput(): void {
    this.setState((prev) => ({ ...prev, pendingUserInput: undefined }));
  }

  public setStreamingText(text: string | null): void {
    this.setState((prev) => ({ ...prev, streamingText: text }));
  }

  public setStreamingReasoning(text: string | null): void {
    this.setState((prev) => ({ ...prev, streamingReasoning: text }));
  }

  public updateToolPresentationByCallId(
    toolCallId: string,
    patch: { argsPreview?: string; presentation?: MessagePresentation; subAgentId?: string }
  ): void {
    this.setState((prev) => updateToolPresentationByCallIdState(prev, toolCallId, patch));
  }

  public setLiveTurnPresentation(presentation: LiveTurnPresentation | null): void {
    this.setState((prev) => ({ ...prev, liveTurnPresentation: presentation }));
  }

  /**
   * Persist finished turn steps onto the assistant and clear live projection in
   * one state update — avoids an empty-rail frame where groups vanish then
   * reappear with new reconstruct ids.
   */
  public finishLiveTurnPresentation(
    assistantId: string,
    turnPresentation: LiveTurnPresentation
  ): void {
    this.setState((prev) => finishLiveTurnPresentationState(prev, assistantId, turnPresentation));
  }

  public applyToolCallLifecycle(transition: ToolCallTransition): void {
    this.setState((prev) => applyToolCallLifecycleState(prev, transition));
  }

  /**
   * Clear the live projection only. The append-only lifecycle log is kept so a
   * crash-style map loss can be rebuilt via {@link reprojectToolCallRecordsFromLog}.
   */
  public clearToolCallRecords(): void {
    this.setState(clearToolCallRecordsState);
  }

  /** Rebuild {@link AgentState.toolCallRecords} from the session lifecycle log. */
  public reprojectToolCallRecordsFromLog(): void {
    this.setState(reprojectToolCallRecordsState);
  }

  /** Drop the append-only log (session end / switch). Does not touch messages. */
  public clearToolCallLifecycleLog(): void {
    this.setState(clearToolCallLifecycleLogState);
  }

  public recordHarnessRecovery(event: RecoveryEvent): void {
    this.setState((prev) => recordHarnessRecoveryState(prev, event));
  }

  public recordHarnessPolicyDecision(decision: GuardDecision): void {
    this.setState((prev) => recordHarnessPolicyDecisionState(prev, decision));
  }

  public recordHarnessToolOutcome(outcome: ToolOutcomePresentation | undefined): void {
    if (!outcome) return;
    this.setState((prev) => recordHarnessToolOutcomeState(prev, outcome));
  }

  /** Surface an operator-facing notice (e.g. a serving-stack advisory), with its catalog phrase. */
  public setHarnessInlineNotice(notice: string, noticePhrase?: DisplayPhrase): void {
    if (!notice) return;
    this.setState((prev) => ({
      ...prev,
      harnessInlineNotice: notice,
      harnessInlineNoticePhrase: noticePhrase
    }));
  }

  /** What the last submit is about (`presentation/submit-topic.ts`). */
  public setSubmitTopic(topic: SubmitTopic | undefined): void {
    if (this.getState().submitTopic === topic) return;
    this.setState((prev) => ({ ...prev, submitTopic: topic }));
  }

  public setActiveTool(tool: string | null, toolCallId?: string | null): void {
    this.setState((prev) => ({
      ...prev,
      activeTool: tool,
      activeToolCallId: tool === null ? null : (toolCallId ?? prev.activeToolCallId)
    }));
  }

  public setLoading(loading: boolean): void {
    this.setState((prev) => ({ ...prev, isLoading: loading }));
  }

  public setTelemetry(
    progress?: number,
    tps?: number,
    completionTokensDelta?: number,
    completionTokensExact?: number
  ): void {
    this.setState((prev) =>
      setTelemetryState(prev, progress, tps, completionTokensDelta, completionTokensExact)
    );
  }

  public setGenerationOutcome(
    phase: GenerationPhase,
    notice?: string,
    failureKind?: ProviderFailureKind,
    noticePhrase?: DisplayPhrase
  ): void {
    this.setState((prev) =>
      setGenerationOutcomeState(prev, phase, notice, failureKind, noticePhrase)
    );
  }

  public setSuspendedGenerationPhase(
    phase: "awaiting_permission" | "awaiting_input" | "working"
  ): void {
    this.setState((prev) => setSuspendedGenerationPhaseState(prev, phase));
  }

  /** Context-bridge / history compaction in flight (see `setCompactingActivityState`). */
  public setCompactingActivity(active: boolean): void {
    this.setState((prev) => setCompactingActivityState(prev, active));
  }

  public resetCompletionTokens(): void {
    this.setState((prev) => ({ ...prev, completionTokens: 0 }));
  }
}
