import type { RunNetChangesReader } from "../presentation/turn-rail-owner.js";
import type { AnyAgentEvent, EventSubscription } from "../events.js";
import type { AgentOrchestrator } from "../orchestrator/orchestrator.js";
import type { WorkspaceGrant } from "../../tools/sandbox-roots.js";
import { projectToolCallTransitions } from "../tool-call-record.js";
import type { AgentStore } from "../store/agent-store.js";
import { handleBridgeEvent } from "./event-bridge-run-events.js";
import {
  clearStreamingReasoningBuffers,
  ensureTurnAssistantStubBeforeTools,
  hasVisibleStreamingTurn,
  preserveVisibleStreamingTurn
} from "./event-bridge-streaming.js";
import { StreamingDisplaySanitizer } from "../streaming-display-sanitizer.js";
import type { StreamedToolCallSignature } from "./event-bridge-streaming-tools.js";
import { StreamTelemetryProjector, type ServingContextInputs } from "./event-bridge-telemetry.js";
import {
  cancelInFlightToolRows,
  consumeFinishedTurnPresentation,
  finalizeUserTurnPresentation,
  openTurnTranscriptSeed,
  splitLiveTurnBeforeSteer,
  type TurnTerminalPhase
} from "./event-bridge-turn-presentation.js";
import { failInFlightToolsOnLiveRail } from "./event-bridge-turn-lifecycle.js";
import { providerFailureRowPhrase } from "../../provider/provider-errors.js";
import { renderBasePhrase } from "../../display-catalog/render-phrase.js";
import { LiveTurnTracker, type LiveTurnPresentation } from "../presentation/index.js";
import { planProgress } from "../presentation/plan-stamps.js";
import type { AttachmentCitationSource } from "../presentation/formatters/attachment-citations.js";
import { childDraftCallId, type DesignPageDraft } from "../design-page-draft.js";
import type { DesignStageLatch } from "../design-stage.js";
import type { SubAgentRunPresentation } from "../../contracts/presentation-types.js";

export type { ServingContextInputs } from "./event-bridge-telemetry.js";

/**
 * Bridge between orchestrator events and the store. Per-event handling lives
 * in `event-bridge-run-events.ts` and its siblings; the live rail handoff in
 * `event-bridge-turn-presentation.ts`; streamed text in
 * `event-bridge-streaming*.ts`. Those modules read and write the fields below,
 * which are therefore not `private` — `AgentEventBridge` itself is not part of
 * the package's public surface (never re-exported from `index.ts`).
 */
export class AgentEventBridge {
  toolCallArgs = new Map<string, Record<string, unknown>>();
  /** Sub-agent run each `spawn_subagent` / `subagent_task` call started or addressed (`linkSubAgentStep`). */
  private readonly subAgentIdByCall = new Map<string, string>();
  streamedToolCallPreviews = new Set<string>();
  /**
   * Last presented state (name, argument size) + first `startedAt` per streamed call id. Content
   * events repeat every call each flush; an unchanged call must keep its
   * presentation objects so the identity-diffed patches stay empty.
   */
  streamedToolCallSignatures = new Map<string, StreamedToolCallSignature>();
  readonly displaySanitizer = new StreamingDisplaySanitizer();
  lastStreamingUpdate = 0;
  pendingStreamingContent: string | null = null;
  pendingStreamingReasoning: string | null = null;
  /**
   * Full cumulative reasoning for one-shot commit (stub / stop preserve) and for
   * the live `streamingReasoning` field. The patch plane ships growth as
   * `streamingReasoningAppend`; the rail step only gets the short rail preview.
   */
  fullStreamingReasoning: string | null = null;
  streamingTimer: ReturnType<typeof setTimeout> | null = null;
  private subscription: EventSubscription | null = null;
  lastTurnEndedCommittedAssistant = false;
  /** Assistant stub reserved before streamed tool placeholders (transcript ordering). */
  openTurnAssistantId: string | null = null;
  readonly liveTurnTracker = new LiveTurnTracker(
    () => openTurnTranscriptSeed(this.store),
    () => {
      const { todos, activeTodoObligationEpochId } = this.store.getState();
      return planProgress(todos, activeTodoObligationEpochId);
    },
    (steps) => {
      const designStage = this.designStage?.current(steps);
      return designStage ? { designStage } : {};
    }
  );
  /** Draft of the design page a streaming write is producing; null until a send binds one. */
  designDraft: DesignPageDraft | null = null;
  /** The design step of this submit; null outside a design project. */
  designStage: DesignStageLatch | null = null;
  /** The holder keys of the streaming writes each running sub-agent's steps carry. */
  private readonly childDraftCallIds = new Map<string, ReadonlySet<string>>();
  /** Citable attachments of the current submit (`[A1]` → numbered source). */
  attachmentCitationSources: AttachmentCitationSource[] = [];
  readonly telemetry: StreamTelemetryProjector;

  /** Read grants for answer file links and a running step's file (working folder + granted folders); host-supplied. */
  fileLinkGrants: () => readonly WorkspaceGrant[] = () => [];
  /** What the run left on disk, for its file list; host-supplied where runs are checkpointed. */
  runNetChanges: RunNetChangesReader | undefined;
  /** The active skills' `intermediate_files` globs, read when a write result is presented. */
  intermediateFiles: () => readonly string[] = () => [];

  setAttachmentCitationSources(sources: AttachmentCitationSource[]): void {
    this.attachmentCitationSources = sources;
  }

  /** Pass the presentation a tracker call just returned to skip building it a second time. */
  syncLiveTurnPresentation(
    presentation: LiveTurnPresentation | null = this.liveTurnTracker.getPresentation()
  ): void {
    this.releaseSettledDesignDrafts(presentation);
    this.store.setLiveTurnPresentation(presentation);
  }

  /** The rail and the sub-agents' runs carry a draft only while its write streams; once the step settles the draft is gone. */
  private releaseSettledDesignDrafts(presentation: LiveTurnPresentation | null): void {
    if (!this.designDraft) return;
    const carried = new Set<string>();
    for (const step of presentation?.steps ?? []) {
      if (step.designDraft && step.toolCallId) carried.add(step.toolCallId);
    }
    for (const ids of this.childDraftCallIds.values()) {
      for (const id of ids) carried.add(id);
    }
    this.designDraft.retain(carried);
  }

  /** `run` is a sub-agent's run after an update (undefined: it ended); its streaming writes keep their drafts. */
  carryChildDrafts(childId: string, run: SubAgentRunPresentation | undefined): void {
    const drafting = (run?.steps ?? []).filter((step) => step.designDraft);
    const ids = drafting.map((step) => childDraftCallId(childId, step.id));
    const ref = drafting[0]?.designDraft?.ref;
    if (ids.length > 0) this.childDraftCallIds.set(childId, new Set(ids));
    else this.childDraftCallIds.delete(childId);
    if (ref && this.designStage?.notePageDraft(ref)) this.syncLiveTurnPresentation();
    else this.releaseSettledDesignDrafts(this.liveTurnTracker.getPresentation());
  }

  /** The run a sub-agent tool call started or addressed rides on its transcript row and rail step. */
  linkSubAgentStep(toolCallId: string, agentId: string): void {
    this.subAgentIdByCall.set(toolCallId, agentId);
    this.store.updateToolPresentationByCallId(toolCallId, { subAgentId: agentId });
    if (this.liveTurnTracker.setStepFields(toolCallId, { subAgentId: agentId }))
      this.syncLiveTurnPresentation();
  }

  /** The run behind a sub-agent tool call: the one its start linked, else the roster entry `subagent_task` names. */
  subAgentIdFor(
    toolName: string,
    toolCallId: string | undefined,
    args: Record<string, unknown> | undefined
  ): string | undefined {
    const linked = toolCallId ? this.subAgentIdByCall.get(toolCallId) : undefined;
    if (linked || toolName !== "subagent_task") return linked;
    const named = [args?.agent_id, args?.to].find((value) => typeof value === "string");
    const key = named?.trim().toLowerCase();
    if (!key) return undefined;
    return this.store
      .getState()
      .activeSubAgents.find(
        (agent) => agent.id.toLowerCase() === key || agent.name.toLowerCase() === key
      )?.id;
  }

  recordToolCallCreated(id: string, toolName: string, args: string): void {
    const at = Date.now();
    this.store.applyToolCallLifecycle({ type: "created", id, toolName, arguments: args, at });
    this.store.applyToolCallLifecycle({ type: "started", id, at });
  }

  recordToolCallFinished(id: string, result: string, error?: string): void {
    if (this.isToolCallCancelled(id)) return;
    this.store.applyToolCallLifecycle({
      type: "finished",
      id,
      result,
      at: Date.now(),
      ...(error ? { error } : {})
    });
  }

  public isToolCallCancelled(id: string): boolean {
    const state = this.store.getState();
    const records =
      state.toolCallRecords.length > 0
        ? state.toolCallRecords
        : projectToolCallTransitions(state.toolCallLifecycleLog);
    return records.some((record) => record.id === id && record.status === "cancelled");
  }

  /** Finalize in-flight tool calls as cancelled across lifecycle, transcript, and live rail. */
  public cancelInFlightTools(summary = "Stopped by user"): string[] {
    const cancelled = cancelInFlightToolRows(
      this.store,
      this.liveTurnTracker,
      this.toolCallArgs,
      summary
    );
    this.releaseSettledDesignDrafts(this.liveTurnTracker.getPresentation());
    return cancelled;
  }

  clearStreamingTimer(): void {
    if (this.streamingTimer) {
      clearTimeout(this.streamingTimer);
      this.streamingTimer = null;
    }
  }

  hasVisibleStreamingTurn(): boolean {
    return hasVisibleStreamingTurn(this);
  }

  preserveVisibleStreamingTurn(): void {
    preserveVisibleStreamingTurn(this);
  }

  ensureTurnAssistantStubBeforeTools(): void {
    ensureTurnAssistantStubBeforeTools(this);
  }

  /** Drop live reasoning buffers (turn end / discard). */
  clearStreamingReasoningBuffers(): void {
    clearStreamingReasoningBuffers(this);
  }

  constructor(
    readonly orchestrator: AgentOrchestrator,
    readonly store: AgentStore,
    private epoch: number,
    _callbacks: Record<string, unknown> = {}, // reserved for future streaming callbacks
    /**
     * Serving-stack facts the bridge cannot know (configured budget, discovered
     * window, model profile). Supplied by the composition root; when absent the
     * bridge simply skips advisories.
     */
    readonly getServingContext?: () => ServingContextInputs | undefined,
    /**
     * Workspace root — what answer file links and a running step's file
     * resolve against. Optional so tests and headless
     * callers need not supply it.
     */
    readonly workspaceRoot?: string,
    /**
     * Same directory as session JSON + replay sidecar. `null` disables persist
     * (tests). Omit to use the default sessions dir.
     */
    sessionsDir?: string | null
  ) {
    this.telemetry = new StreamTelemetryProjector(store, getServingContext, sessionsDir);
  }

  get promptProgress(): number {
    return this.telemetry.promptProgress;
  }
  get tokensPerSecond(): number | undefined {
    return this.telemetry.tokensPerSecond;
  }

  public attach(): void {
    // Store the subscription so it can be cleaned up via detach()
    this.subscription = this.orchestrator.on((event) => this.handle(event));
  }

  handle(event: AnyAgentEvent): void {
    handleBridgeEvent(this, event);
  }

  /** A bridge in the same surroundings for a sub-agent's own store; its events come through `handle`. */
  forSubAgent(store: AgentStore): AgentEventBridge {
    const { orchestrator, workspaceRoot } = this;
    const own = new AgentEventBridge(orchestrator, store, 0, {}, undefined, workspaceRoot, null);
    own.fileLinkGrants = this.fileLinkGrants;
    own.intermediateFiles = this.intermediateFiles;
    return own;
  }

  /**
   * Drain the live tracker into a finished turn presentation (or null when empty).
   * Used for atomic handoff on final assistant commit — caller persists in the
   * same store update that flips `generating` false.
   */
  public consumeFinishedTurnPresentation(
    reasoning?: string,
    terminalPhase: TurnTerminalPhase = "completed"
  ): LiveTurnPresentation | null {
    return consumeFinishedTurnPresentation(
      this.liveTurnTracker,
      this.store.getState().messages,
      reasoning,
      terminalPhase
    );
  }

  /** Persist live steps onto the turn-final assistant at user-submit completion. */
  public finalizeUserTurnPresentation(terminalPhase: TurnTerminalPhase = "completed"): void {
    this.designDraft?.settleStarters();
    finalizeUserTurnPresentation(
      this.store,
      this.liveTurnTracker,
      terminalPhase,
      this.runNetChanges
    );
  }

  /**
   * The user stopped the run: what streamed so far becomes the turn's answer
   * before the live fields clear. The row stays the open turn's, so a
   * `turn_ended` the run still sends lands in it and not in a second one.
   */
  public settleStoppedTurn(): void {
    this.openTurnAssistantId = preserveVisibleStreamingTurn(this);
    this.finalizeUserTurnPresentation("cancelled");
  }

  /** The finished segment for a steered user message, drained from the live rail. */
  public splitLiveTurnBeforeSteer():
    { assistantId: string; turnPresentation: LiveTurnPresentation } | undefined {
    return splitLiveTurnBeforeSteer(this.store, this.liveTurnTracker);
  }

  /**
   * Mark in-flight tool rows failed with a provider-disconnect reason before
   * `finalizeUserTurnPresentation` freezes the rail.
   */
  public failInFlightToolsForProviderError(error: unknown): string[] {
    const copy = providerFailureRowPhrase(error);
    return failInFlightToolsOnLiveRail(this, renderBasePhrase(copy), copy);
  }

  /**
   * Remove this bridge's event handler from the orchestrator.
   * Call this before attaching a new bridge to the same orchestrator
   * to prevent handler accumulation across turns.
   */
  public detach(): void {
    this.clearStreamingTimer();
    // Clear all accumulator maps so they don't hold references after detach
    this.toolCallArgs.clear();
    this.subAgentIdByCall.clear();
    this.streamedToolCallPreviews.clear();
    this.streamedToolCallSignatures.clear();
    this.designDraft?.clear();
    this.childDraftCallIds.clear();
    this.subscription?.unsubscribe();
    this.subscription = null;
  }
}
