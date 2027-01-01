import type { ToolOutcomePresentation } from "../airlock/types.js";
import type {
  LiveTurnPresentation,
  MessagePresentation
} from "../../contracts/presentation-types.js";
import {
  applySystemMessageState,
  resumeTurnState,
  applyToolMessageState,
  applySteeredUserMessageState,
  applyUserMessageState,
  setRequestTitlesState,
  type UserMessageOrigin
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
  StoreDocumentAttachment
} from "../../contracts/agent-state.js";
import type { InlineWidget, SessionMessageOrigin } from "../../contracts/store-message.js";
import type { NoticeArgsByKind, NoticeKind } from "../../contracts/agent-state.js";
import type { StoreMessageAudience } from "../../contracts/store-message.js";
import { renderNoticeText, splitNoticeArgs } from "../../display-catalog/notices.js";
import { withFailureView } from "../presentation/failure-view.js";
import { BASE_DISPLAY_LOCALE } from "../../utils/display-locale.js";

import { applyCompactionChange, type CompactionChange } from "./agent-store-compaction-reducers.js";
import type { SubAgentRunPresentation } from "../../contracts/presentation-types.js";
/** What the transcript writer reads and changes on the store that owns the state. */
export interface TranscriptWriterDeps {
  getState(): AgentState;
  setState(updater: (prev: AgentState) => AgentState): void;
}

/**
 * The writes that add message rows, numbered by the order counter this owns,
 * and those that rewrite or drop assistant rows and request titles.
 */
export class TranscriptWriter {
  private messageOrderCounter = 0;

  constructor(private readonly deps: TranscriptWriterDeps) {}

  public resetMessageCounter(value: number): void {
    this.messageOrderCounter = value;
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
    origin?: UserMessageOrigin
  ): void {
    const meta = this.nextMessageMeta();
    this.deps.setState((prev) =>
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
   * the assistant above the new bubble in the same update. `joinsRun: false`: a note to an idle chat.
   */
  public applySteeredUserMessage(
    text: string,
    split?: { assistantId: string; turnPresentation: LiveTurnPresentation },
    fromSession?: SessionMessageOrigin,
    joinsRun = true
  ): void {
    const meta = this.nextMessageMeta();
    this.deps.setState((prev) =>
      applySteeredUserMessageState(prev, meta, text, split, fromSession, joinsRun)
    );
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
    this.deps.setState((prev) =>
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
    this.deps.setState((prev) => patchAssistantMessageState(prev, id, patch));
  }

  public setRequestTitles(titles: ReadonlyMap<string, string>): void {
    this.deps.setState((prev) => setRequestTitlesState(prev, titles));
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
    this.deps.setState((prev) =>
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
    this.deps.setState((prev) =>
      applyAssistantMessageState(prev, meta, text, agentId, reasoning, toolCalls, presentation)
    );
    return meta.id;
  }

  public discardLastAssistantMessage(): void {
    this.deps.setState(discardLastAssistantMessageState);
  }

  public discardAssistantMessage(messageId: string): void {
    this.deps.setState((prev) => discardAssistantMessageState(prev, messageId));
  }

  /** `reasoning` is the cumulative text of the call; the store field holds only the open thought. */
  public preserveDiscardedAssistantMessage(reasoning?: string): string | null {
    // The message-order counter only advances when the streamed text/reasoning
    // is actually visible — mirrors the previous inline lazy-eval behavior.
    const current = this.deps.getState();
    const shouldCommitStreaming =
      (current.streamingText ?? "").trim().length > 0 ||
      (reasoning ?? current.streamingReasoning ?? "").trim().length > 0;
    const meta = shouldCommitStreaming ? this.nextMessageMeta() : undefined;
    this.deps.setState((prev) => preserveDiscardedAssistantMessageState(prev, meta, reasoning));
    return meta?.id ?? null;
  }

  /** A plain system message without a notice kind (harness lines, legacy callers). */
  public applySystemMessage(text: string, audience?: StoreMessageAudience): void {
    const meta = this.nextMessageMeta();
    this.deps.setState((prev) => applySystemMessageState(prev, meta, text, audience));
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
    this.deps.setState((prev) =>
      applySystemMessageState(
        prev,
        meta,
        text,
        audience,
        undefined,
        {
          kind,
          args: withFailureView(BASE_DISPLAY_LOCALE, kind, scalars, phrases),
          ...(Object.keys(phrases).length > 0 ? { phrases } : {})
        },
        modelText
      )
    );
  }

  /** Continue: the same turn goes on. */
  public applyResume(): void {
    this.deps.setState(resumeTurnState);
    this.applyNotice("resuming", {}, "control");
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
    this.deps.setState((prev) =>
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

  /** Start notice of a sub-agent run, carrying its structured run record. */
  public applySubAgentRunNotice(text: string, run: SubAgentRunPresentation): void {
    const meta = this.nextMessageMeta();
    this.deps.setState((prev) => applySystemMessageState(prev, meta, text, undefined, run));
  }

  /** Open, complete or settle the compaction checkpoint row. */
  public applyCompaction(change: CompactionChange): void {
    const meta = this.nextMessageMeta();
    this.deps.setState((prev) => applyCompactionChange(prev, meta, change));
  }
}
