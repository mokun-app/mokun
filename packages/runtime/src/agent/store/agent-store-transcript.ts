import type { SubmitUntrustedInput } from "../provenance/untrusted-content-ledger.js";
import type { ToolOutcomePresentation } from "../airlock/types.js";
import type {
  LiveTurnPresentation,
  MessagePresentation
} from "../../contracts/presentation-types.js";
import { createInitialAgentState } from "./agent-store-initial-state.js";
import {
  applySystemMessageState,
  applyToolMessageState,
  applySteeredUserMessageState,
  applyUserMessageState,
  setRequestTitlesState
} from "./agent-store-message-reducers.js";
import {
  applyAssistantMessageState,
  commitStreamingTurnStubState,
  discardAssistantMessageState,
  discardLastAssistantMessageState,
  finalizeAssistantMessageState,
  patchAssistantMessageState,
  preserveDiscardedAssistantMessageState,
  type AssistantCommitPresentation
} from "./agent-store-assistant-reducers.js";

import type {
  AgentState,
  MessageCitation,
  StateListener,
  StoreDocumentAttachment
} from "../../contracts/agent-state.js";
import type { InlineWidget, SessionMessageOrigin } from "../../contracts/store-message.js";
import type { NoticeArgsByKind, NoticeKind } from "../../contracts/agent-state.js";
import type { StoreMessageAudience } from "../../contracts/store-message.js";
import { renderNoticeText, splitNoticeArgs } from "../../display-catalog/notices.js";
import { BASE_DISPLAY_LOCALE } from "../../utils/display-locale.js";

/**
 * The observable state and its transcript: every write that creates, changes or
 * drops a message row, with the row order counter.
 */
export class AgentStoreTranscript {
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

  protected nextMessageMeta(): { id: string; order: number; createdAt: number } {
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
}
