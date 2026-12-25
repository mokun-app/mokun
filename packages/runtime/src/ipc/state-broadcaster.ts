import type { ApprovalMode } from "../permissions/approval-mode.js";
import type { ComposerQueueState, AgentState } from "../agent/store/agent-store-types.js";
import type { ShownGenerationPhase } from "../agent/generation-phase.js";
import type { SubmitTopic } from "../agent/presentation/submit-topic.js";
import type { TalkState } from "../speech/talk/talk-types.js";
import type { DesignSystemImportProgress } from "../design/design-system-import-progress.js";
import type { FolderIndexProgress } from "../project-knowledge/project-knowledge-progress.js";
import type { WebSocket } from "ws";
import type { AgentController } from "../agent/controller/agent-controller.js";
import type { resolveChatThinkingCapabilities } from "../models/chat-thinking-capabilities.js";
import type { CatalogSnapshotFields } from "./catalog-snapshot-fields.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";
import type { ContextUsageLevel } from "../agent/context-budget-advisor.js";
import type { ProviderFailureKind } from "../provider/provider-error-copy.js";
import { fitStateFrameToSocketBudget } from "./transcript-viewport.js";
import type { SessionActivity } from "../agent/session/session-activity.js";
import { broadcastFallbackPlane } from "./broadcast-fallback-plane.js";
import type { CompanionMood } from "../agent/presentation/companion-mood.js";
import { IPC_WEBSOCKET_MESSAGE_BYTE_BUDGET } from "./turn-fidelity-plane.js";
import type { GitStripSnapshot } from "./workspace-git-strip.js";
import type { BrowserPaneState } from "../tools/browser-pane/browser-pane-host.js";
import type { ConversationOutline } from "../agent/presentation/conversation-outline.js";
import type { AgentsStatusWire } from "../agent/agent-runs/agents-wire.js";
import { projectBackgroundTasks, type BackgroundTaskWire } from "./background-tasks-wire.js";
import { SnapshotWireCaches } from "./state-snapshot-cache.js";
import { StateFrameBackpressure } from "./state-frame-backpressure.js";
import { BASE_DISPLAY_LOCALE } from "../utils/display-locale.js";
import { timeSessionOp } from "../utils/session-timing.js";
import {
  companionPathScope,
  scrubPathString,
  type CompanionPathScope
} from "./companion-path-scrub.js";
import { localizeStateSnapshotForTier, snapshotDisplayPhrases } from "./localized-state.js";
import type { PermissionPresentation } from "../contracts/presentation-types.js";
import { createStateSnapshot } from "./state-snapshot.js";
import {
  diagnoseFullStateFallback,
  lightweightPatch,
  stateFrameJson,
  statePatchFrameJson,
  type LightweightStatePatch,
  type StreamingBodies
} from "./state-patch.js";

export { createStateSnapshot } from "./state-snapshot.js";
export {
  PATCHABLE_STATE_KEYS,
  diagnoseFullStateFallback,
  lightweightPatch,
  type LightweightStatePatch
} from "./state-patch.js";

const WS_OPEN = 1;

export interface StateSnapshot extends CatalogSnapshotFields {
  /** Stable per-process id; changes only when the runtime restarts. */
  runtimeInstanceId: string;
  /**
   * The display language this frame's text is in — the catalog key the
   * connection's UI language resolved to (`contracts/ui-locale.json`).
   */
  uiLocale: string;
  /** Light-projected by the Turn-Fidelity Plane when present; full otherwise.
   *  Further windowed by {@link applyTranscriptViewport} on the wire. */
  messages: unknown[];
  /**
   * True when the store has messages older than the wire viewport. Clients
   * call `fetchOlderMessages` to prepend history.
   */
  transcriptOlderAvailable: boolean;
  attachments: unknown[];
  activeModel: string;
  /** Provider the session's `activeModel` runs on (the chat's composer pick). */
  activeProvider: string;
  /** The chat's own thinking level (an agent run's); null = the composer shows the app setting. */
  chatThinkingMode: string | null;
  /** The level the active model really runs at: the chat's or app setting, clamped to the model's levels (its default when unoffered). */
  chatThinkingEffective: string;
  providerHealth: string;
  mcpConnected: number;
  mcpTotal: number;
  generating: boolean;
  generationPhase: ShownGenerationPhase;
  generationNotice: string | undefined;
  /**
   * Class of the failure behind a `failed` phase (`provider-errors.ts`); absent otherwise. Clients
   * pick icon and tone from it and read the notice text only as display copy in the UI language.
   */
  generationFailureKind: ProviderFailureKind | undefined;
  /** Desk-pet mood (`agent/presentation/companion-mood.ts`); clients only animate it. */
  companionMood: CompanionMood;
  /** FIFO follow-ups; `steer` items are injected at the agent's next turn boundary. */
  composerQueue: ComposerQueueState[];
  /** What the last submit is about (`agent/presentation/submit-topic.ts`); clients theme their copy by it. */
  submitTopic: SubmitTopic | null;
  /** Talk mode of this conversation; `null` = off. */
  talk: TalkState | null;
  /** ask | accept-edits | full-auto | plan — how much this chat asks before acting. */
  approvalMode: ApprovalMode;
  canResumeGeneration: boolean;
  resumeUnavailableReason: string | undefined;
  activeSkills: Array<{ id: string; name: string }> | undefined;
  activeSubAgents: unknown[];
  /** `WireTodo[]` (`agent/presentation/todo-obligation-scope.ts`): each item carries `current` — whether it belongs to the active submit. */
  todos: unknown[];
  activeTodoObligationEpochId: string | null;
  isPaused: boolean;
  sessionId: string;
  /** Incognito chat: nothing of it is kept. Changes only with `sessionId`. */
  incognito: boolean;
  streamingText: string | null;
  streamingReasoning: string | null;
  liveTurnPresentation: unknown;
  toolCallRecords: unknown[];
  harnessObservability: unknown;
  harnessInlineNotice: string | null;
  promptProgress: number | undefined;
  tokensPerSecond: number | undefined;
  cacheHitRatio: number | undefined;
  completionTokens: number;
  taskBudget?: AgentState["taskBudget"];
  usageLedger?: AgentState["usageLedger"];
  isLoading: boolean;
  currentView: string;
  contextTokens: number;
  maxContextTokens: number;
  contextWindowSource: AgentState["contextWindowSource"];
  /** How full the window is, on the one user-facing scale; clients render it, never re-derive it. */
  contextUsageLevel: ContextUsageLevel;
  /** The served request by part, scaled to {@link contextTokens}; null before the first request. Clients render it, never re-derive it. */
  contextBreakdown: import("../agent/context-breakdown.js").ContextBreakdown | null;
  activeTool: string | null;
  activeToolCallId: string | null;
  skillsVersion: number;
  availableModels: string[];
  workspaceSummary: string;
  workspaceRoot: string;
  /** Settled disk-change revision of the workspace; bumps once per burst. */
  workspaceFilesRevision: number;
  /** Folder index progress (stages, counts, measured ETA, reason, errors); null before the first pass. */
  folderIndexProgress: FolderIndexProgress | null;
  /** The design-system import in flight (phase, step of steps); null while none runs. */
  designSystemImportProgress: DesignSystemImportProgress | null;
  /** Chat-mode working folder for this session; null when unset. */
  workingFolder: string | null;
  /** Live session composer MCP pins — not AppSettings. */
  sessionChatMcpServers: string[];
  /** Whether the persistent-memory feature is active for this workspace (off in the generic chat space). */
  memoryEnabled: boolean;
  pendingPermission:
    | {
        toolCallId: string;
        toolName: string;
        reason: string;
        command?: string;
        commandSegments?: string[];
        suggestedPrefixes?: string[];
        safetyWarning?: string;
        safetyLevel?: string;
        rememberPathPrefix?: string;
        /** Sub-agent that made the call (`{ id, name }`); absent for the main agent. */
        requestedBy?: { id: string; name: string };
        /** The agent's stated reason for the call; `reason` stays the runtime's own description. */
        purpose?: string;
        /** Settings allow rule the dialog may offer as "always"; `label` names its scope. */
        rememberRule?: { rule: string; label: string };
        /** Present when one answer covers several calls; the first is `toolCallId`, which resolves them all. */
        toolCallIds?: string[];
        /** A dry run's question about one MCP tool: allow = run it for real, deny = skip it. */
        dryRun?: { hint?: "reads" | "destructive" };
        /** Title, tool label, command preview and "always" scopes, in the connection's language. */
        presentation: PermissionPresentation;
      }
    | undefined;
  pendingUserInput:
    | {
        id: string;
        kind?: string;
        question: string;
        reason?: string;
        options: Array<{ id: string; label: string; description?: string }>;
        allowFreeform: boolean;
        multiSelect?: boolean;
        placeholder?: string;
        tree?: Array<{
          name: string;
          value?: string;
          children?: unknown[];
        }>;
        allowFiles?: boolean;
        allowDirectories?: boolean;
        formFields?: Array<{
          id: string;
          kind: string;
          label: string;
          options?: Array<{ id: string; label: string; description?: string }>;
          allowFreeform?: boolean;
          placeholder?: string;
        }>;
        stepIndex?: number;
        stepCount?: number;
        /** The visible step's earlier answer, when the person went back to it (shown as chosen). */
        answered?: { answer: string; optionId?: string; optionIds?: string[]; customText?: string };
      }
    | undefined;
  toolDiagnostics: ReturnType<AgentController["getToolDiagnostics"]>;
  chatThinkingCapabilities: ReturnType<typeof resolveChatThinkingCapabilities>;
  /** Every live conversation of this runtime, by session id (sidebar status). */
  sessionActivity: Record<string, SessionActivity>;
  /** Chats whose run completed while not shown and that were not opened since (sidebar done dot). */
  unseenCompletions: readonly string[];
  /** Repo / branch / uncommitted lines / PR + CI of the focused code session; null without git. */
  gitStrip: GitStripSnapshot | null;
  /** The focused conversation's browser pane (null while no page is open). */
  browserPane: BrowserPaneState | null;
  /** Chapters / requests the client floats as a table of contents (null below 3 entries). */
  conversationOutline: ConversationOutline | null;
  /** Agent runs waiting on the user, next scheduled runs and whether the runtime must stay alive (null: not wired). */
  agentsStatus: AgentsStatusWire | null;
  /** The model's background commands, without command lines; only a companion server sets it (the Mac polls its own list). */
  backgroundTasks?: BackgroundTaskWire[];
}

/** Minimum spacing between state broadcasts (matches the stream emit cadence). */
const BROADCAST_INTERVAL_MS = 50; // @provenance design

/** One UI language's patch baseline: the last frame its clients received. */
interface LocaleBaseline {
  snapshot: StateSnapshot;
  /** Uncapped streaming bodies behind `snapshot` (append diff base). */
  bodies: StreamingBodies;
  /** Revision of the frame that last moved this baseline; a patch names it as its `baseRev`. */
  rev: number;
}

export class IpcStateBroadcaster {
  /** Connected clients and the UI language each renders its chrome in. */
  private readonly clients = new Map<WebSocket, string>();
  private stateUnsubscribe: (() => void) | null = null;
  private workspaceFilesUnsubscribe: (() => void) | null = null;
  private sessionActivityUnsubscribe: (() => void) | null = null;
  private workbenchUnsubscribe: (() => void) | null = null;
  private broadcastTimer: ReturnType<typeof setTimeout> | null = null;
  private lastBroadcastAt = 0;
  private broadcastPending = false;
  /**
   * Patches are diffs against the frame a client last received, and clients of
   * one UI language receive the same frames — one baseline per language.
   */
  private readonly baselines = new Map<string, LocaleBaseline>();
  /** Last revision handed out per language; outlives the baseline so it only ever grows. */
  private readonly revisions = new Map<string, number>();
  /** One per server: the window and the phone may show different chats. */
  private readonly wire = new SnapshotWireCaches();
  private readonly backpressure = new StateFrameBackpressure((ws) => this.baselineFrame(ws));
  constructor(
    private readonly deps: IpcServerDeps,
    private readonly tier: "local" | "companion" = "local"
  ) {}

  start(): void {
    if (this.stateUnsubscribe) return;
    this.subscribeStore();
    // Disk changes are not store changes: the settled revision rides the next patch.
    this.workspaceFilesUnsubscribe =
      this.deps.subscribeWorkspaceFileChanges?.(() => this.scheduleBroadcast()) ?? null;
    // Background chats change only their activity row, not the focused store.
    this.sessionActivityUnsubscribe =
      this.deps.subscribeSessionActivity?.(() => this.scheduleBroadcast()) ?? null;
    // Git strip / browser pane live outside the store.
    this.workbenchUnsubscribe =
      this.deps.subscribeWorkbenchState?.(() => this.scheduleBroadcast()) ?? null;
  }

  private subscribeStore(): void {
    this.stateUnsubscribe = this.deps.store.subscribe(() => {
      this.scheduleBroadcast();
    });
  }

  /**
   * The focused conversation changed: `deps.store` now names another store.
   * Follow it and send what differs from the last frame — the same diff a
   * session switch inside one store produced.
   */
  rebindStore(): void {
    if (!this.stateUnsubscribe) return;
    this.stateUnsubscribe();
    this.subscribeStore();
    this.broadcastState();
  }

  stop(): void {
    if (this.stateUnsubscribe) {
      this.stateUnsubscribe();
      this.stateUnsubscribe = null;
    }
    this.workspaceFilesUnsubscribe?.();
    this.workspaceFilesUnsubscribe = null;
    this.sessionActivityUnsubscribe?.();
    this.sessionActivityUnsubscribe = null;
    this.workbenchUnsubscribe?.();
    this.workbenchUnsubscribe = null;
    if (this.broadcastTimer) {
      clearTimeout(this.broadcastTimer);
      this.broadcastTimer = null;
    }
    for (const ws of this.clients.keys()) ws.close();
    this.clients.clear();
    this.backpressure.stop();
    this.broadcastPending = false;
    this.baselines.clear();
  }

  /** @param locale the client's display language (`resolveDisplayLocale`); the base when absent. */
  addClient(ws: WebSocket, locale: string = BASE_DISPLAY_LOCALE): void {
    // Patches are diffs against the language's baseline, and the new client's
    // snapshot moves that baseline. Ship what existing clients are owed first,
    // or the pending changes (e.g. streaming append chunks) never reach them.
    if (this.clients.size > 0) this.flushPendingBroadcast();
    this.clients.set(ws, locale);
    // Clients already on this language keep their revision: the frame that joins
    // the new client is the baseline they hold, not a step past it.
    const rev = this.baselines.get(locale)?.rev ?? this.nextRevision(locale);
    const fitted = fitStateFrameToSocketBudget(this.getStateSnapshot(locale), (data) =>
      stateFrameJson(data, rev)
    );
    ws.send(fitted.json);
    this.baselines.set(locale, {
      snapshot: fitted.snapshot,
      bodies: this.currentStreamBodies(),
      rev
    });
  }

  /**
   * A client that detected a gap (a patch whose `baseRev` it does not hold) asks
   * for the baseline again: one full frame at the current revision, after which
   * its patches line up. Pending changes ship first so the frame is current.
   */
  resync(ws: WebSocket): void {
    if (!this.clients.has(ws)) return;
    this.flushPending();
    const frame = this.baselineFrame(ws);
    if (frame !== null && ws.readyState === WS_OPEN) ws.send(frame);
  }

  /** Ship what the coalescer still owes, so the baseline is current. */
  flushPending(): void {
    if (this.broadcastPending) this.flushPendingBroadcast();
  }

  /** The state frame (full snapshot + revision) of the baseline `ws` follows. */
  private baselineFrame(ws: WebSocket): string | null {
    const baseline = this.baselines.get(this.clients.get(ws) ?? BASE_DISPLAY_LOCALE);
    return baseline ? stateFrameJson(baseline.snapshot, baseline.rev) : null;
  }

  /** Revision of the baseline a client of `locale` follows; `null` while it has none. */
  currentRevision(locale: string = BASE_DISPLAY_LOCALE): number | null {
    return this.baselines.get(locale)?.rev ?? null;
  }

  private nextRevision(locale: string): number {
    const rev = (this.revisions.get(locale) ?? 0) + 1;
    this.revisions.set(locale, rev);
    return rev;
  }

  private currentStreamBodies(): StreamingBodies {
    const state = this.deps.store.getState();
    return { text: state.streamingText ?? null, reasoning: state.streamingReasoning ?? null };
  }

  removeClient(ws: WebSocket): void {
    const locale = this.clients.get(ws);
    this.clients.delete(ws);
    this.backpressure.forget(ws);
    if (locale !== undefined && ![...this.clients.values()].includes(locale)) {
      this.baselines.delete(locale);
    }
  }

  /** The state a client of `locale` and this server's tier sees. */
  getStateSnapshot(locale: string = BASE_DISPLAY_LOCALE): StateSnapshot {
    return this.tierSnapshot(
      createStateSnapshot(this.deps, this.wire),
      locale,
      snapshotDisplayPhrases(this.deps.store.getState())
    );
  }

  private companionScope(): CompanionPathScope {
    const known = this.deps.companionPathRoots?.(this.deps.store.getState().sessionId);
    return companionPathScope(known?.roots ?? [], known?.home);
  }

  private tierSnapshot(
    shared: StateSnapshot,
    locale: string,
    phrases: ReturnType<typeof snapshotDisplayPhrases>
  ): StateSnapshot {
    const localized = localizeStateSnapshotForTier(
      shared,
      locale,
      this.tier,
      phrases,
      this.tier === "companion" ? this.companionScope() : undefined
    );
    if (this.tier === "local") return localized;
    return {
      ...localized,
      backgroundTasks: this.wire.identity.stable(
        "backgroundTasks",
        projectBackgroundTasks(this.deps)
      )
    };
  }

  broadcastState(): void {
    timeSessionOp("state.broadcast", () => this.broadcastStateNow(), {
      sessionId: this.deps.store.getState().sessionId
    });
  }

  private broadcastStateNow(): void {
    this.lastBroadcastAt = Date.now();
    const shared = createStateSnapshot(this.deps, this.wire);
    const phrases = snapshotDisplayPhrases(this.deps.store.getState());
    const bodies = this.currentStreamBodies();
    // One frame per UI language present; the base language is the shared snapshot itself.
    for (const locale of new Set(this.clients.values())) {
      const snapshot = this.tierSnapshot(shared, locale, phrases);
      const previous = this.baselines.get(locale) ?? null;
      const patch = lightweightPatch(previous?.snapshot ?? null, snapshot, {
        previous: previous?.bodies ?? null,
        next: bodies
      });
      // A store notification can leave every wire-visible field unchanged. Keep
      // the baseline current without sending a full transcript for that no-op.
      if (previous && patch !== null && Object.keys(patch).length === 0) {
        this.baselines.set(locale, { snapshot, bodies, rev: previous.rev });
        continue;
      }
      const rev = this.nextRevision(locale);
      const patchJson =
        patch === null || !previous
          ? null
          : serializePatchWithinBudget(patch, rev, previous.rev, snapshot.sessionId);
      if (patchJson === null) {
        if (patch === null) {
          broadcastFallbackPlane.note(
            diagnoseFullStateFallback(previous?.snapshot ?? null, snapshot)
          );
        }
        // A frame over the clients' receive cap drops the connection; the fit
        // guard shrinks the transcript if one ever is. The baseline tracks what
        // clients actually received.
        const fitted = fitStateFrameToSocketBudget(snapshot, (data) => stateFrameJson(data, rev));
        this.baselines.set(locale, { snapshot: fitted.snapshot, bodies, rev });
        for (const [ws, clientLocale] of this.clients) {
          if (clientLocale === locale) this.backpressure.sendStateFrame(ws, fitted.json);
        }
        continue;
      }
      this.baselines.set(locale, { snapshot, bodies, rev });
      for (const [ws, clientLocale] of this.clients) {
        if (clientLocale === locale) this.backpressure.sendStateFrame(ws, patchJson);
      }
    }
  }

  broadcastSessionListUpdated(): void {
    this.broadcast(JSON.stringify({ type: "sessionListUpdated" }));
  }

  broadcastError(category: string, message: string): void {
    // The raw text names Mac paths; a companion client reads them as relative ones.
    const shown =
      this.tier === "companion" ? scrubPathString(message, this.companionScope()) : message;
    this.broadcast(
      JSON.stringify({ type: "runtimeError", category, message: shown, timestamp: Date.now() })
    );
  }

  private flushPendingBroadcast(): void {
    if (this.broadcastTimer) {
      clearTimeout(this.broadcastTimer);
      this.broadcastTimer = null;
    }
    this.broadcastPending = false;
    this.broadcastState();
  }

  /**
   * Leading-edge coalescer: the stream handler already sets the ~50 ms token
   * cadence, so a change after a quiet interval ships on the next tick (the
   * synchronous store batch completes first) instead of always waiting a
   * further 50 ms — which stacked latency and made broadcasts carry 0 or 2
   * upstream flushes.
   */
  scheduleBroadcast(): void {
    // No socket, no diff base to keep: `addClient` snapshots fresh.
    if (this.clients.size === 0) return;
    this.broadcastPending = true;
    if (this.broadcastTimer) return;
    const wait = Math.max(0, BROADCAST_INTERVAL_MS - (Date.now() - this.lastBroadcastAt));
    this.broadcastTimer = setTimeout(() => {
      this.broadcastTimer = null;
      if (this.broadcastPending) {
        this.broadcastPending = false;
        this.broadcastState();
      }
    }, wait);
  }

  private broadcast(data: string): void {
    for (const ws of this.clients.keys()) {
      if (ws.readyState === WS_OPEN) ws.send(data);
    }
  }
}

/**
 * The serialized `statePatch`, or null when it would not fit one socket
 * message: an over-budget patch drops the client like an over-budget `state`,
 * so the caller sends the fitted full state instead.
 */
function serializePatchWithinBudget(
  patch: LightweightStatePatch,
  rev: number,
  baseRev: number,
  sessionId: string
): string | null {
  const json = statePatchFrameJson(patch, rev, baseRev, sessionId);
  const bytes = Buffer.byteLength(json);
  if (bytes <= IPC_WEBSOCKET_MESSAGE_BYTE_BUDGET) return json;
  broadcastFallbackPlane.note({
    reason: "patch_over_budget",
    detail: `statePatch is ${bytes} bytes`
  });
  return null;
}
