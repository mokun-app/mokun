/**
 * Per-conversation run state held by {@link AgentController} (live and session
 * orchestrators, prompt cache, context epoch, KV slot guard) and the builder for the narrow host bags the
 * extracted `send-composer*.ts` / `mcp-task-tools.ts` modules operate on.
 * Those modules never see the controller — only these interfaces — so there is
 * no import cycle back to `agent-controller.ts`.
 */
import type { AgentStore } from "./agent-store.js";
import type { AgentControllerDeps } from "./agent-controller-deps.js";
import type { AgentOrchestrator } from "./orchestrator.js";
import type { AgentEventBridge } from "./agent-event-bridge.js";
import type { SendComposerHost } from "./send-composer-host.js";
import type { McpTaskToolsHost } from "./mcp-task-tools.js";
import type { ControllerToolSurface } from "./agent-controller-tool-surface.js";
import { kvSlotLeaseFor, type KvSlotTicket } from "./kv-slot-session-guard.js";
import { UntrustedContentLedger } from "./provenance/untrusted-content-ledger.js";
import { hasSteeredComposerItems } from "./composer-queue.js";
import {
  AmbientInputStore,
  createContextEpochController,
  createDefaultContextSourceRegistry,
  type ContextEpochController
} from "./context-epoch/index.js";

export class ControllerSessionState {
  currentOrchestrator: AgentOrchestrator | null = null;
  sessionOrchestrator: AgentOrchestrator | null = null;
  sessionModeKey: string | null = null;
  /**
   * Ambient Context Epoch (env/date/mode). Distinct from history-compaction
   * model-bridge epochs.
   */
  readonly contextEpochAmbientInputs = new AmbientInputStore();
  readonly contextEpochController: ContextEpochController = createContextEpochController(
    createDefaultContextSourceRegistry(this.contextEpochAmbientInputs)
  );
  /** This conversation's hold on its endpoint's KV slot for the running submit. */
  kvSlotTicket: KvSlotTicket | null = null;
  eventBridge: AgentEventBridge | null = null;
  epoch = 0;
  /**
   * Memoized system prompt — rebuilt only when its inputs change. Avoids
   * re-running section joins + skill injection on every user turn when the
   * workspace, todos, mode, and tool list are all unchanged.
   */
  promptCache: { key: string; prompt: string } | null = null;

  private untrustedLedger: { sessionId: string; ledger: UntrustedContentLedger } | null = null;

  /**
   * The conversation's untrusted-content ledger: it outlives every orchestrator
   * built for the session and is dropped when another session takes over.
   * `isNew` is true once per ledger, so its caller replays stored history into it.
   */
  ledgerFor(sessionId: string): { ledger: UntrustedContentLedger; isNew: boolean } {
    if (this.untrustedLedger?.sessionId === sessionId) {
      return { ledger: this.untrustedLedger.ledger, isNew: false };
    }
    const ledger = new UntrustedContentLedger();
    this.untrustedLedger = { sessionId, ledger };
    return { ledger, isNew: true };
  }

  /** The ledger when this conversation has one already; a later replay covers it otherwise. */
  existingLedger(sessionId: string): UntrustedContentLedger | null {
    return this.untrustedLedger?.sessionId === sessionId ? this.untrustedLedger.ledger : null;
  }

  /** The orchestrator that owns the conversation right now (live run first). */
  activeOrchestrator(): AgentOrchestrator | null {
    return this.currentOrchestrator ?? this.sessionOrchestrator;
  }

  resetContextEpoch(): void {
    this.contextEpochController.reset();
    this.contextEpochAmbientInputs.clear();
  }
}

export interface ControllerHostInput {
  deps: AgentControllerDeps;
  store: AgentStore;
  session: ControllerSessionState;
  surface: ControllerToolSurface;
  prepareTools: SendComposerHost["prepareTools"];
  refreshToolsForActiveRun: SendComposerHost["refreshToolsForActiveRun"];
  flushComposerQueue: SendComposerHost["flushComposerQueue"];
  takeSteeredComposerInputs: SendComposerHost["takeSteeredComposerInputs"];
}

export function buildSendComposerHost(input: ControllerHostInput): SendComposerHost {
  const { deps, store, session, surface } = input;
  return {
    deps,
    store,

    getPromptCache: () => session.promptCache,
    setPromptCache: (cache) => {
      session.promptCache = cache;
    },

    getMcpServerHold: () => surface.mcpServerHold,
    pruneAutoSurfaceAtCompaction: () => surface.pruneAutoSurfaceAtCompaction(),

    getCurrentOrchestrator: () => session.currentOrchestrator,
    setCurrentOrchestrator: (orchestrator) => {
      session.currentOrchestrator = orchestrator;
    },
    getSessionOrchestrator: () => session.sessionOrchestrator,
    setSessionOrchestrator: (orchestrator) => {
      session.sessionOrchestrator = orchestrator;
    },
    getSessionLedger: (sessionId) => session.ledgerFor(sessionId),
    getSessionModeKey: () => session.sessionModeKey,
    setSessionModeKey: (key) => {
      session.sessionModeKey = key;
    },
    getContextEpochController: () => session.contextEpochController,
    getContextEpochAmbientInputs: () => session.contextEpochAmbientInputs,
    resetContextEpochController: () => session.resetContextEpoch(),
    acquireKvSlot: async () => {
      session.kvSlotTicket?.release();
      session.kvSlotTicket = null;
      const baseUrl = deps.getProviderBaseUrl?.()?.trim();
      if (!baseUrl) return;
      const state = store.getState();
      session.kvSlotTicket = await kvSlotLeaseFor(baseUrl).acquire(
        state.sessionId,
        deps.getProviderApiKey?.(),
        { persist: state.incognito !== true }
      );
    },
    releaseKvSlot: (options) => {
      session.kvSlotTicket?.release(options);
      session.kvSlotTicket = null;
    },

    getEventBridge: () => session.eventBridge,
    setEventBridge: (bridge) => {
      session.eventBridge = bridge;
    },

    getEpoch: () => session.epoch,
    incrementEpoch: () => ++session.epoch,

    getTaskEnabledMcpServers: () => surface.taskEnabledMcpServers,
    getSwitchedOffChatTools: () => surface.switchedOffChatTools,
    getLoadedChatTools: () => surface.loadedChatTools,
    getSessionComposerMcpPins: () => surface.sessionComposerMcpPins,

    getToolDiagnostics: () => surface.toolDiagnostics,

    prepareTools: input.prepareTools,
    refreshToolsForActiveRun: input.refreshToolsForActiveRun,
    resolveMcpUnavailableServers: () => surface.resolveMcpUnavailableServers(),
    flushComposerQueue: input.flushComposerQueue,
    takeSteeredComposerInputs: input.takeSteeredComposerInputs,
    hasSteeredComposerInputs: () => hasSteeredComposerItems(store.getState().composerQueue)
  };
}

/** {@link buildSendComposerHost} plus the last-tool-refresh query, for `mcp-task-tools.ts`. */
export function buildMcpTaskToolsHost(input: ControllerHostInput): McpTaskToolsHost {
  return {
    ...buildSendComposerHost(input),
    getLastPrepareQuery: () => input.surface.lastPrepareQuery
  };
}
