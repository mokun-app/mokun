import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import type { ToolDescriptor } from "../sub-agent.js";
import type { WarmTurnSurface } from "../side-call/warm-side-call.js";
import type { AgentStore, StoreMessage } from "../store/agent-store.js";
import type { AgentControllerDeps } from "./agent-controller-deps.js";
import type { SessionMessageOrigin } from "../../contracts/store-message.js";
import { cancelAllPermissionAsks } from "../permission/permission-ask-queue.js";
import { kvSlotLeaseFor } from "../kv-slot-session-guard.js";
import { cancelAllUserInputAsks } from "../user-input-ask-queue.js";
import { flushComposerQueue, settlePassiveQueueItems } from "./agent-controller-composer-flush.js";
import { recordHarnessNote, recordSessionNote } from "../session/session-message-note.js";
import {
  cutAssistantTextInHistory,
  restoreConversationHistory,
  truncateConversationHistory
} from "./agent-controller-history.js";
import {
  appendComposerQueue,
  removeComposerQueueItem,
  replaceComposerQueueItem,
  steerComposerQueueItem,
  unsteerComposerQueue,
  withComposerSteerability,
  type ComposerQueueItem,
  type ComposerSteerContext,
  type SteerComposerQueueResult
} from "../composer/composer-queue.js";
import { ComposerItemTracker } from "../composer/composer-item-tracker.js";
import { takeSteeredComposerInputs } from "../composer/composer-queue-steer.js";
import type { SteeredUserInput } from "../orchestrator/types.js";
import type { ToolDiagnostics } from "../prepare-tools.js";
import type { DocumentAttachmentContext } from "../composer/composer-resume.js";
import { sendComposerImpl, type SendComposerOptions } from "../composer/send-composer.js";
import { ComposerAdmissionLedger } from "../composer/composer-admission-ledger.js";
import type { SendComposerHost } from "../composer/send-composer-host.js";
import type { PersistedContextEpoch } from "../context-epoch/index.js";
import {
  enableMcpServerForTask,
  refreshToolsForActiveRun,
  type McpTaskToolsHost
} from "../mcp-task-tools.js";
import { callMcpToolForTask, searchMcpToolsForTask } from "../mcp-capability-tools.js";
import { runMcpScriptForTask } from "../mcp-script-tool.js";
import { wireCodeRepairSession, wireSkillHookConsent } from "./agent-controller-wiring.js";
import { ControllerToolSurface } from "./agent-controller-tool-surface.js";
import {
  ControllerSessionState,
  buildMcpTaskToolsHost,
  buildSendComposerHost,
  type ControllerHostInput
} from "./agent-controller-session-state.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { warmSideCallLane } from "../warm-side-call-host.js";
import { DesignMomentRecorder } from "../design-moment-recorder.js";
import { phrase, renderBasePhrase } from "../../display-catalog/render-phrase.js";

export type { ToolDiagnostics };
export type { DocumentAttachmentContext };
export type { AgentControllerDeps };

/**
 * Façade the IPC server and CLI drive. Owns no policy: tool-surface state lives
 * in {@link ControllerToolSurface}, per-conversation run state in
 * {@link ControllerSessionState}, and submit behavior in `send-composer*.ts`.
 */
export class AgentController {
  private readonly session = new ControllerSessionState();
  private readonly toolSurface: ControllerToolSurface;
  public readonly flushItems = new ComposerItemTracker(() => this.store.getState().composerQueue);
  /** Bumped by every Stop — a flushed run the user stopped ends the chain. */
  private stopCount = 0;
  /** This conversation's idempotent-send ledger (`clientMessageId`). */
  public readonly composerAdmissions = new ComposerAdmissionLedger();
  private readonly designMoments: DesignMomentRecorder;

  constructor(
    public store: AgentStore,
    private deps: AgentControllerDeps
  ) {
    this.toolSurface = new ControllerToolSurface(deps, store);
    this.designMoments = new DesignMomentRecorder(deps, () => this.store, this.session);
    wireCodeRepairSession(deps, this.session);
    this.toolSurface.refreshMcpCatalogSnapshot();
    wireSkillHookConsent(deps, store);
  }

  /**
   * Hot-reload MCP tools without restarting the runtime.
   * Called after toggleMcpServer / addMcpServer / removeMcpServer.
   */
  public updateMcpTools(
    tools: NonNullable<AgentControllerDeps["mcpTools"]>,
    pinnedNames?: string[],
    configuredServerNames?: string[],
    connectedServerNames?: string[],
    disabledServerNames?: string[],
    disabledToolsByServer?: Record<string, string[]>
  ): void {
    this.toolSurface.applyMcpToolsUpdate(
      tools,
      pinnedNames,
      configuredServerNames,
      connectedServerNames,
      disabledServerNames,
      disabledToolsByServer
    );
  }

  /** Settings per-tool deny list changed — no reconnect, just hide those schemas. */
  public updateMcpDisabledTools(disabledToolsByServer: Record<string, string[]>): void {
    this.toolSurface.applyMcpDisabledTools(disabledToolsByServer);
    void this.refreshToolsForActiveRun(this.toolSurface.lastPrepareQuery, "mcp_disabled_tools");
  }

  /**
   * Strip one MCP server's tools after its circuit opens mid-session so the
   * next turn cannot keep calling a dead Workflow/Jira/Confluence server.
   */
  public disableMcpServerTools(serverId: string): void {
    if (!this.toolSurface.stripMcpServer(serverId)) return;
    void this.refreshToolsForActiveRun(
      this.toolSurface.lastPrepareQuery,
      `mcp_circuit_open:${serverId.trim()}`
    );
  }

  /** True when an MCP tool's server is still considered reachable. */
  public isMcpServerAvailable(serverId: string): boolean {
    return this.toolSurface.isMcpServerAvailable(serverId);
  }

  public getEpoch(): number {
    return this.session.epoch;
  }

  public getToolDiagnostics(): ToolDiagnostics {
    return this.toolSurface.toolDiagnostics;
  }

  /**
   * Task-enable auto-attached MCP servers (e.g. code-mode `codegraph-workspace`)
   * once their tools are in the activation pool. No tool refresh — caller already
   * reloaded MCP tools.
   */
  public seedAutoAttachedMcpServers(serverIds: Iterable<string>): void {
    this.toolSurface.seedAutoAttachedMcpServers(serverIds);
  }

  public setTaskEnabledMcpServers(servers: string[]): void {
    this.toolSurface.setInspectorTaskEnabledMcpServers(servers);
    void this.refreshToolsForActiveRun(
      this.toolSurface.lastPrepareQuery,
      "inspector:setTaskMcpServers"
    );
  }

  /**
   * History compaction paid a prefix re-prefill. Drop unused auto groups / MCP
   * and unfreeze the monotonic tool surface so the next prepare can shrink.
   */
  public pruneAutoSurfaceAtCompaction(): void {
    this.toolSurface.pruneAutoSurfaceAtCompaction();
  }

  public async enableMcpServerForTask(server: string, reason?: string): Promise<string> {
    return enableMcpServerForTask(this.mcpTaskToolsHost(), server, reason);
  }

  /** `search_mcp_tools` — ranked tools of enabled MCP servers + unconnected catalog connectors. */
  public searchMcpTools(args: Record<string, unknown>): Promise<string> {
    return Promise.resolve(searchMcpToolsForTask(this.sendComposerHost(), args));
  }

  /** `call_mcp_tool` the orchestrator did not admit: its reason, or the connector consent. */
  public async callMcpTool(args: Record<string, unknown>): Promise<string> {
    return callMcpToolForTask(this.sendComposerHost(), args);
  }

  /** `run_mcp_script` — a sandboxed program chaining MCP calls; each is judged as its own tool. */
  public async runMcpScript(args: Record<string, unknown>): Promise<string> {
    return runMcpScriptForTask(this.sendComposerHost(), args);
  }

  /** Snapshot for `request_run_goal` — null outside an active loop. */
  public getRunGoalState(): {
    current: import("../policy/run-goal-policy.js").RunGoal;
    overrideCount: number;
  } | null {
    const loopCtx = this.session.currentOrchestrator?.run.activeLoopCtx;
    if (!loopCtx) return null;
    return { current: loopCtx.runGoal, overrideCount: loopCtx.runGoalOverrideCount };
  }

  /** Apply a `request_run_goal` override onto the live loop. */
  public commitRunGoal(
    goal: import("../policy/run-goal-policy.js").RunGoal,
    _meta: { reason?: string }
  ): void {
    const loopCtx = this.session.currentOrchestrator?.run.activeLoopCtx;
    if (!loopCtx) return;
    loopCtx.applyRunGoalOverride(goal);
  }

  /** The folder this conversation's tools and shells run in (kept current by `syncWorkspaceRoot`). */
  public get workspaceRoot(): string {
    return this.deps.workspaceRoot;
  }

  /** Retarget cwd when switching to/from a worktree-bound session. */
  public syncWorkspaceRoot(root: string): void {
    (this.deps as { workspaceRoot: string }).workspaceRoot = root;
    const orch = this.session.activeOrchestrator();
    if (orch) (orch as { workspaceRoot: string }).workspaceRoot = root;
  }

  /** Steer when a parallel session already touched the same repo path. */
  public noteCrossSessionWriteWarning(warning: string): void {
    // The warning text is deterministic per (path, other session) set, so a
    // repeated write to the same conflicting path is one durable notice, not a
    // new history message per write.
    this.session.activeOrchestrator()?.history.addSystemNoticeOnce(warning);
  }

  public async refreshToolsForActiveRun(contextQuery: string, reason: string): Promise<boolean> {
    return refreshToolsForActiveRun(this.mcpTaskToolsHost(), contextQuery, reason);
  }

  /**
   * Ask about a just-loaded skill's hooks before its body is rendered, so the
   * hooks notice in the body states what will run.
   */
  public async prepareSkillHooks(): Promise<void> {
    await this.deps.hookRunner?.prepareSkillHooks();
  }

  /**
   * Focus prefetch: load this chat's slot KV ahead of its next submit (the
   * lease skips it while another chat is mid-submit on the endpoint).
   */
  public prefetchKvSlot(): void {
    const baseUrl = this.deps.getProviderBaseUrl?.()?.trim();
    if (!baseUrl) return;
    const state = this.store.getState();
    kvSlotLeaseFor(baseUrl).prefetch(state.sessionId, this.deps.getProviderApiKey?.(), {
      persist: state.incognito !== true
    });
  }

  /** Cold-start restore of a stored conversation (`agent-controller-history.ts`). */
  public restoreHistory(messages: ProviderMessage[]): void {
    this.prefetchKvSlot();
    restoreConversationHistory(this.session, this.toolSurface, this.deps, this.store, messages);
  }

  /** Cut model-facing history to the retained store messages after rewind / regenerate / edit. */
  public truncateConversationHistory(
    retainedMessages: StoreMessage[],
    previousMessages?: readonly StoreMessage[]
  ): void {
    truncateConversationHistory(this.session, this.store, retainedMessages, previousMessages);
  }

  /** Cut the latest assistant answer in the model-facing history to the part the user heard (talk-mode barge-in). */
  public cutAssistantTextInHistory(original: string, kept: string): boolean {
    return cutAssistantTextInHistory(this.session, original, kept);
  }

  /** Persistable Context Epoch blob for session JSON (null if not initialized). */
  public getPersistedContextEpoch(): PersistedContextEpoch | null {
    return this.session.contextEpochController.toPersistedState();
  }

  /**
   * Rehydrate Context Epoch after {@link restoreHistory}. Invalid payloads are ignored.
   * Call only after restoreHistory (which resets the controller).
   */
  public hydrateContextEpoch(persisted: unknown): boolean {
    return this.session.contextEpochController.hydrateFromPersisted(persisted);
  }

  /** Enqueue a follow-up while a turn is generating (FIFO; never replaces). */
  public enqueueComposerFollowUp(item: ComposerQueueItem): void {
    const stamped = withComposerSteerability(item, this.composerSteerContext());
    this.store.setState((prev) => ({
      ...prev,
      composerQueue: appendComposerQueue(prev.composerQueue, stamped)
    }));
  }

  /** Remove one queued item, or all of them when `id` is omitted. */
  public clearComposerQueue(id?: string): void {
    this.store.setState((prev) => ({
      ...prev,
      composerQueue: removeComposerQueueItem(prev.composerQueue, id)
    }));
  }

  /** Edit one queued item in place (same id and position). */
  public replaceComposerQueueItem(item: ComposerQueueItem): void {
    const stamped = withComposerSteerability(item, this.composerSteerContext());
    this.store.setState((prev) => ({
      ...prev,
      composerQueue: replaceComposerQueueItem(prev.composerQueue, stamped)
    }));
  }

  /**
   * Steer: the running agent reads this item at its next turn boundary (plain
   * text only — see `composerSteerBlocker`). When nothing is generating, THIS
   * item is sent right away through the full submit pipeline instead.
   */
  public steerComposerQueue(id: string): SteerComposerQueueResult {
    const queue = this.store.getState().composerQueue;
    if (!this.store.getState().generating) {
      if (!queue?.some((item) => item.id === id)) return { ok: false, reason: "not_found" };
      void this.flushComposerQueue(id);
      return { ok: true, queue: [...queue] };
    }
    const result = steerComposerQueueItem(queue, id, this.composerSteerContext());
    if (!result.ok) return result;
    this.store.setState((prev) => ({ ...prev, composerQueue: result.queue }));
    return result;
  }

  /**
   * Hand steered items to the running orchestrator (turn-boundary injection):
   * each passes the user's UserPromptSubmit hook, leaves the queue and appears
   * in the transcript as a user message now; a blocked one returns to the queue.
   */
  public takeSteeredComposerInputs(): Promise<SteeredUserInput[]> {
    return takeSteeredComposerInputs({
      store: this.store,
      hookRunner: this.deps.hookRunner ?? undefined,
      workspaceRoot: this.deps.workspaceRoot,
      getEpoch: () => this.session.epoch,
      splitLiveTurn: () => this.session.eventBridge?.splitLiveTurnBeforeSteer()
    });
  }

  /** MCP servers the running submit offers — a steer may not need more. */
  private composerSteerContext(): ComposerSteerContext {
    return {
      activeMcpServers: new Set([
        ...this.toolSurface.taskEnabledMcpServers,
        ...this.toolSurface.sessionComposerMcpPins
      ])
    };
  }

  /** Send the next queued follow-up once generation settles (`id`: the item the user steered while idle). */
  public async flushComposerQueue(id?: string): Promise<void> {
    return flushComposerQueue(
      {
        store: this.store,
        attachments: this.deps.attachments,
        flushItems: this.flushItems,
        epoch: () => this.session.epoch,
        stopCount: () => this.stopCount,
        send: (input, options) => this.sendComposer(input, options),
        note: (item) => this.noteQueuedItem(item)
      },
      id
    );
  }

  /** An FYI from another session, kept in this idle chat without a run (`session-message-note.ts`). */
  public noteSessionMessage(text: string, origin: SessionMessageOrigin): void {
    recordSessionNote(this.store, this.session, text, origin);
  }

  /** Puts FYIs from other sessions that no run took into the transcript (a chat about to be released keeps nothing in its queue). */
  public settlePassiveQueue(): void {
    settlePassiveQueueItems(this.store, (item) => this.noteQueuedItem(item));
  }

  private noteQueuedItem(item: ComposerQueueItem): void {
    if (item.notice) this.noteHarnessNotice(item.notice, item.text);
    else if (item.fromSession) this.noteSessionMessage(item.text, item.fromSession);
  }

  /** A note from the harness to an idle chat: the user reads it in their language, the model reads `text` (`session-message-note.ts`). */
  public noteHarnessNotice(notice: NonNullable<ComposerQueueItem["notice"]>, text: string): void {
    recordHarnessNote(this.store, this.session, notice, text);
  }

  public async sendComposer(input: string, options: SendComposerOptions = {}): Promise<void> {
    return sendComposerImpl(this.sendComposerHost(), input, options);
  }

  private hostInput(): ControllerHostInput {
    return {
      deps: this.deps,
      store: this.store,
      session: this.session,
      surface: this.toolSurface,
      prepareTools: (query, rerankReason) => this.prepareTools(query, rerankReason),
      refreshToolsForActiveRun: (query, reason) => this.refreshToolsForActiveRun(query, reason),
      flushComposerQueue: () => this.flushComposerQueue(),
      takeSteeredComposerInputs: () => this.takeSteeredComposerInputs()
    };
  }

  private sendComposerHost(): SendComposerHost {
    return buildSendComposerHost(this.hostInput());
  }

  private mcpTaskToolsHost(): McpTaskToolsHost {
    return buildMcpTaskToolsHost(this.hostInput());
  }

  public cancel(options: { silent?: boolean } = {}): void {
    this.session.epoch += 1;
    this.stopCount += 1;
    this.session.eventBridge?.cancelInFlightTools("Stopped by user");
    // The orchestrator's cancel stops the shell commands its model and
    // sub-agents are waiting on — never their background handles, the user's
    // inspector terminal or another chat's work, so no process-global kill here.
    this.session.currentOrchestrator?.cancel();
    // MCP / other host-owned side effects (disconnect stdio clients, etc.).
    try {
      this.deps.cancelSideEffects?.();
    } catch (error) {
      noteSuppressedError("agent-controller.cancel", error);
    }
    const state = this.store.getState();
    if (state.pendingPermission) {
      cancelAllPermissionAsks(this.store);
    }
    if (state.pendingUserInput) {
      cancelAllUserInputAsks(this.store);
    }
    this.session.eventBridge?.settleStoppedTurn();
    this.store.setLoading(false);
    const stopped = phrase("error.stopped_by_user");
    this.store.setGenerationOutcome(
      "stopped",
      options.silent ? undefined : renderBasePhrase(stopped),
      undefined,
      options.silent ? undefined : stopped
    );
    // Steered items not yet injected fall back to "send after the run"; the
    // queue itself stays (the cancelled submit's finally does not flush it).
    this.store.setState((prev) => {
      const composerQueue = unsteerComposerQueue(prev.composerQueue);
      return { ...prev, isPaused: false, ...(composerQueue ? { composerQueue } : {}) };
    });
    settlePassiveQueueItems(this.store, (item) => this.noteQueuedItem(item));
  }

  /**
   * Stable chat prompt prefix for idle KV-preserving forks (auto-memory).
   * Empty when no orchestrator is live yet.
   */
  public async getForkPrefix(): Promise<ProviderMessage[]> {
    if (!this.session.currentOrchestrator) return [];
    return this.session.currentOrchestrator.getForkPrefix();
  }

  /**
   * Surface of the live turn's last request, for side calls wired outside the
   * orchestrator (web digest, research planner). Undefined when nothing is
   * running — those callers then send their isolated form.
   * See `agent/side-call/warm-side-call.ts`.
   */
  public getWarmTurnSurface(): WarmTurnSurface | undefined {
    return this.session.currentOrchestrator?.getWarmTurnSurface();
  }

  /** `getWarmTurnSurface` continued by the final answer, for idle side calls after a run. */
  public getForkSurface(): WarmTurnSurface | undefined {
    return this.session.currentOrchestrator?.getForkSurface();
  }

  /** Time one design moment (U1–U5) on this chat's trace, split by serving class. */
  public recordDesignMoment(input: Parameters<DesignMomentRecorder["record"]>[0]): void {
    this.designMoments.record(input);
  }

  /** This chat's warm side call and history fact, for a caller outside the loop (`warm-side-call-host.ts`). */
  public warmSideCallLane() {
    return warmSideCallLane(this.deps, this.store, this.session);
  }

  public getScanSession():
    import("../../tools/project-verify-baseline.js").ScanSession | undefined {
    return this.session.activeOrchestrator()?.getScanSession();
  }

  /** How the last run ended — the turn state machine's terminal phase (headless exit codes). */
  public lastRunOutcome(): "completed" | "blocked" | "cancelled" | "failed" | undefined {
    const phase = this.session.activeOrchestrator()?.turnState?.current;
    return phase === "completed" ||
      phase === "blocked" ||
      phase === "cancelled" ||
      phase === "failed"
      ? phase
      : undefined;
  }

  public noteSessionFileWriteBaseline(relPath: string, preWriteContent: string | null): void {
    this.session.activeOrchestrator()?.noteSessionFileWriteBaseline(relPath, preWriteContent);
  }

  private async prepareTools(
    query: string,
    rerankReason = "initial"
  ): Promise<{ routerTools: ToolDescriptor[]; subAgentTools: ToolDescriptor[] }> {
    return this.toolSurface.prepare({
      query,
      rerankReason,
      executeBuiltinTool: (toolCall) => this.deps.executeBuiltinTool(toolCall)
    });
  }
}
