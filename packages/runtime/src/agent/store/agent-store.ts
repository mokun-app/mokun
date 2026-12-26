import type { TodoItem } from "../../tools/todo.js";
import type { ToolCallTransition } from "../tool-call-record.js";
import type { RecoveryEvent } from "../turn/run/recovery-event.js";
import type { GuardDecision } from "../policy/types.js";
import type { ToolOutcomePresentation } from "../airlock/types.js";
import type {
  LiveTurnPresentation,
  MessagePresentation,
  SubAgentRunPresentation
} from "../../contracts/presentation-types.js";
import { ObservableAgentState } from "./agent-store-observable.js";
import { TranscriptWriter } from "./agent-store-transcript.js";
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
import type { MainModelPick } from "../../models/role-provider-policy.js";
import type { ProviderFailureKind } from "../../provider/provider-error-copy.js";
import {
  updateSubAgentRunState,
  updateToolPresentationByCallIdState
} from "./agent-store-message-reducers.js";
import { finishLiveTurnPresentationState } from "./agent-store-assistant-reducers.js";

// Re-exported for the public API (`index.ts`); the shapes live in `contracts/`.
export type {
  AgentState,
  MessageCitation,
  StoreAttachment,
  StoreDocumentAttachment,
  SubAgentInfo
} from "../../contracts/agent-state.js";
export type {
  InlineWidget,
  SessionMessageOrigin,
  StoreMessage
} from "../../contracts/store-message.js";
import type {
  AgentState,
  GenerationPhase,
  NoticeArgsByKind,
  NoticeKind,
  StateListener,
  SubAgentInfo
} from "../../contracts/agent-state.js";
import type { StoreMessage, StoreMessageAudience } from "../../contracts/store-message.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import type { SubmitTopic } from "../presentation/submit-topic.js";

/**
 * A lightweight reactive store for the agent state.
 * Allows decoupling the core orchestration loop from client surfaces.
 */
export class AgentStore {
  private readonly observable: ObservableAgentState;
  private readonly transcript = new TranscriptWriter({
    getState: () => this.getState(),
    setState: (updater) => this.setState(updater)
  });

  constructor(initialState: Partial<AgentState> = {}) {
    this.observable = new ObservableAgentState(initialState);
  }

  public getState(): AgentState {
    return this.observable.getState();
  }

  public setState(updater: (prev: AgentState) => AgentState): void {
    this.observable.setState(updater);
  }

  public subscribe(listener: StateListener): () => void {
    return this.observable.subscribe(listener);
  }

  public resetMessageCounter(value: number): void {
    this.transcript.resetMessageCounter(value);
  }

  public applyUserMessage(...args: Parameters<TranscriptWriter["applyUserMessage"]>): void {
    this.transcript.applyUserMessage(...args);
  }

  public applySteeredUserMessage(
    ...args: Parameters<TranscriptWriter["applySteeredUserMessage"]>
  ): void {
    this.transcript.applySteeredUserMessage(...args);
  }

  public commitStreamingTurnStub(
    ...args: Parameters<TranscriptWriter["commitStreamingTurnStub"]>
  ): string {
    return this.transcript.commitStreamingTurnStub(...args);
  }

  public patchAssistantMessage(
    ...args: Parameters<TranscriptWriter["patchAssistantMessage"]>
  ): void {
    this.transcript.patchAssistantMessage(...args);
  }

  public setRequestTitles(titles: ReadonlyMap<string, string>): void {
    this.transcript.setRequestTitles(titles);
  }

  public finalizeAssistantMessage(
    ...args: Parameters<TranscriptWriter["finalizeAssistantMessage"]>
  ): void {
    this.transcript.finalizeAssistantMessage(...args);
  }

  public applyAssistantMessage(
    ...args: Parameters<TranscriptWriter["applyAssistantMessage"]>
  ): string {
    return this.transcript.applyAssistantMessage(...args);
  }

  public discardLastAssistantMessage(): void {
    this.transcript.discardLastAssistantMessage();
  }

  public discardAssistantMessage(messageId: string): void {
    this.transcript.discardAssistantMessage(messageId);
  }

  public preserveDiscardedAssistantMessage(
    ...args: Parameters<TranscriptWriter["preserveDiscardedAssistantMessage"]>
  ): string | null {
    return this.transcript.preserveDiscardedAssistantMessage(...args);
  }

  public applySystemMessage(...args: Parameters<TranscriptWriter["applySystemMessage"]>): void {
    this.transcript.applySystemMessage(...args);
  }

  public applyNotice<K extends NoticeKind>(
    kind: K,
    args: NoticeArgsByKind[K],
    audience?: StoreMessageAudience,
    modelText?: string
  ): void {
    this.transcript.applyNotice(kind, args, audience, modelText);
  }

  public applyToolMessage(...args: Parameters<TranscriptWriter["applyToolMessage"]>): void {
    this.transcript.applyToolMessage(...args);
  }

  public applySubAgentRunNotice(
    ...args: Parameters<TranscriptWriter["applySubAgentRunNotice"]>
  ): void {
    this.transcript.applySubAgentRunNotice(...args);
  }

  public applyCompaction(...args: Parameters<TranscriptWriter["applyCompaction"]>): void {
    this.transcript.applyCompaction(...args);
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

  /** Update the open run of `agentId` in place (no-op once it finished). */
  public updateSubAgentRun(
    agentId: string,
    update: (run: SubAgentRunPresentation) => SubAgentRunPresentation
  ): void {
    this.setState((prev) => updateSubAgentRunState(prev, agentId, update));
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
