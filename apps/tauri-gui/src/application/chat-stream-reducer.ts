/**
 * Ordered snapshot/delta reduction for the chat transcript plane.
 *
 * Authority: `packages/runtime/src/ipc/state-patch.ts`
 * (`LightweightStatePatch`, `LIVE_PATCHABLE_SNAPSHOT_KEYS`) and
 * `agent/live-reasoning-rail.ts` (append-vs-replace). Delta validation and
 * merge live in `chat-stream-deltas.ts`. Wire validation itself stays in the
 * runtime IPC owner. Follow-up: re-export the canonical `PATCHABLE_STATE_KEYS`
 * through the planned browser-safe runtime surface instead of mirroring.
 *
 * Rules enforced here (CONTRACTS.md):
 * - One stream: frames apply serially by `deliveryIndex` from a single
 *   connection. Stale duplicates are ignored; index gaps invalidate.
 * - The server's initial `state` snapshot is the only bootstrap source — a
 *   patch arriving with no base (or from an unknown connection) never builds a
 *   partial transcript masquerading as complete state.
 * - Absent fields mean unchanged; explicit null clears. Unknown patch fields
 *   are ignored observably (forward compatibility).
 * - Streaming-body appends (reasoning and answer text) concatenate, and an
 *   append with no accumulated base invalidates instead of fabricating a
 *   partial body.
 * - On overflow/decode failure the stream is invalidated (`needsFreshSnapshot`)
 *   and the existing transcript is preserved — never cleared, never silently
 *   gapped. Recovery arrives as a fresh `state` snapshot.
 * - Non-transcript frames (`sessionListUpdated`, `runtimeError`) consume their
 *   index but leave transcript state untouched.
 */

import type { RuntimeStreamEvent } from "@mokun/runtime/ipc/browser";
import { readTodos, type TodoItemView } from "../domain/todo.js";
import {
  readProviderCatalogStatus,
  type ProviderCatalogStatusRow
} from "../domain/provider-catalog-status.js";
import {
  readConnectedProviders,
  type ConnectedProviderRow
} from "../domain/connected-providers.js";
import { readLocalEngine, type LocalEngineStatus } from "../domain/local-engine.js";
import {
  readModelChoices,
  readUnavailableModels,
  type ModelChoiceRef,
  type UnavailableModelRef
} from "../domain/unavailable-models.js";
import {
  EMPTY_TOOL_DIAGNOSTICS,
  readToolDiagnostics,
  type ToolDiagnosticsView
} from "../domain/composer-tool-surface.js";
import {
  applyWireFrameMessages,
  applyWireLiveTurnDelta,
  applyWireMessagesDelta,
  hasWireId,
  readWireLiveTurn,
  readWireLiveTurnDelta,
  readWireMessagesDelta,
  type WireLiveTurn,
  type WireMessage
} from "./chat-stream-deltas.js";
import { isRecord } from "../domain/is-record.js";

export type { WireLiveTurn, WireMessage, WireTurnStep } from "./chat-stream-deltas.js";

/**
 * Scalar snapshot keys accepted in a `statePatch`, mirroring
 * `LIVE_PATCHABLE_SNAPSHOT_KEYS`. `messages` / `liveTurnPresentation` use
 * dedicated deltas; `streamingText` / `streamingReasoning` are handled as
 * full-value/replace fields alongside their `*Append` fast paths.
 */
export const PATCHABLE_SCALAR_KEYS = [
  "generating",
  "generationPhase",
  "generationNotice",
  // Failure class behind a `failed` phase; the notice text is already in the UI language.
  "generationFailureKind",
  "companionMood",
  "canResumeGeneration",
  "resumeUnavailableReason",
  "toolCallRecords",
  "harnessObservability",
  "harnessInlineNotice",
  "promptProgress",
  "tokensPerSecond",
  "cacheHitRatio",
  "completionTokens",
  "taskBudget",
  "usageLedger",
  "isLoading",
  "contextTokens",
  "maxContextTokens",
  // Where the window came from (`assumed` = no server or catalog reported it).
  "contextWindowSource",
  // How full the window is on the one user-facing scale (runtime-owned; rendered as-is).
  "contextUsageLevel",
  // What the prompt is made of per part (runtime-scaled to `contextTokens`; null clears).
  "contextBreakdown",
  "mcpConnected",
  "mcpTotal",
  "activeTool",
  "activeToolCallId",
  "transcriptOlderAvailable",
  "activeSubAgents",
  // Folder index progress (runtime-owned scalar; rendered as-is, never re-derived).
  "folderIndexProgress",
  // The import buttons show its phase line (`designImportStatus`).
  "designSystemImportProgress",
  // Every live conversation's status (runtime-owned; the sidebar renders it).
  "sessionActivity",
  // Chats whose background run completed and that were not opened since (sidebar done dot).
  "unseenCompletions",
  // Queued follow-ups (runtime FIFO; decoded by `readComposerQueue` in the store).
  "composerQueue",
  // Set and cleared per permission ask (null clears); decoded by
  // `readPendingPermission` in `chat-store-view.ts`.
  "pendingPermission",
  // What the last submit is about (`domain/submit-topic.ts`): themes the
  // placeholder and the working line.
  "submitTopic",
  // Workbench scalars (decoded in `domain/git-strip.ts`, `domain/browser-pane.ts`,
  // `domain/conversation-outline.ts`); null clears.
  "gitStrip",
  "browserPane",
  "conversationOutline",
  // Agent runs waiting on the user, next runs and keep-alive (runtime-owned; null clears).
  "agentsStatus",
  // The todo obligation epoch and the composer's pending attachment rows; no
  // view reads them yet, so they stay in the bag as sent.
  "activeTodoObligationEpochId",
  "attachments",
  // The chat's effective thinking level; `projectStreamEvent` folds it into `models`.
  "chatThinkingEffective",
  // Talk mode (runtime-owned: phase, locale, stream id, status; null when off).
  "talk"
] as const;

export type PatchableScalarKey = (typeof PATCHABLE_SCALAR_KEYS)[number];

/**
 * Scalars only a full `state` frame carries (never patchable). A frame is the
 * whole state, so a key it omits is cleared, never kept.
 */
export const SNAPSHOT_SCALAR_KEYS = [
  // Blocking user-input ask; the runtime serializes "no ask" by omitting the key.
  "pendingUserInput",
  // Skills working in the live turn (`[{ id, name }]`); the composer's skills chip shows them.
  "activeSkills",
  // Bumps when skills change on disk; only a full frame carries it (the Skills view re-lists).
  "skillsVersion"
] as const;

export type SnapshotScalarKey = (typeof SNAPSHOT_SCALAR_KEYS)[number];

export type ScalarKey = PatchableScalarKey | SnapshotScalarKey;

type Scalars = Partial<Record<ScalarKey, unknown>>;

/** Keeps `scalars` referentially equal when no scalar key changes, so subscribers of the bag skip token-only patches. */
function patchScalars(current: Scalars, patch: Record<string, unknown>): Scalars {
  let next: Scalars | null = null;
  for (const key of PATCHABLE_SCALAR_KEYS) {
    const value = patch[key];
    if (value === undefined) continue;
    if (value === null) {
      if (!(key in current)) continue;
      next ??= { ...current };
      delete next[key];
    } else if (!Object.is(current[key], value)) {
      next ??= { ...current };
      next[key] = value;
    }
  }
  return next ?? current;
}

export interface ChatStreamState {
  connectionId: string | null;
  runtimeInstanceId: string | null;
  /** The chat `messages` belong to, from the latest full snapshot. */
  sessionId: string | null;
  lastDeliveryIndex: number;
  messages: WireMessage[];
  liveTurn: WireLiveTurn | null;
  streamingText: string | null;
  streamingReasoning: string | null;
  scalars: Scalars;
  /** Session task list from the latest snapshot or `todos` patch. */
  todos: TodoItemView[];
  /** Workspace root from the latest full snapshot (null for chat surface). */
  workspaceRoot: string | null;
  /** Generated workspace summary from the latest full snapshot. */
  workspaceSummary: string;
  /**
   * Settled workspace disk-change revision (runtime watcher). Snapshot and
   * patch field; explorers and open editors refresh when it changes.
   */
  workspaceFilesRevision: number;
  /** Provider health label from the latest full snapshot (e.g. "healthy"). */
  providerHealth: string | null;
  /** Per-provider model-catalog reachability. */
  providerCatalogStatus: ProviderCatalogStatusRow[];
  /** The providers that are set up, in the order added; null on older runtimes. Snapshot and patch field. */
  connectedProviders: ConnectedProviderRow[] | null;
  /** Mokun's own engine with its downloads; null without one. Snapshot and patch field. */
  localEngine: LocalEngineStatus | null;
  /** Checked models a live listing proves gone (pickers hide them) — full-snapshot field, never patched. */
  unavailableModels: UnavailableModelRef[];
  /** The runtime's own chat-picker list (provider labels included); null on older runtimes. */
  modelChoices: ModelChoiceRef[] | null;
  transcriptOlderAvailable: boolean;
  /** Session composer MCP pins from the full snapshot. */
  sessionChatMcpServers: string[];
  /** Live MCP diagnostics + chat capability catalog for the composer. */
  toolDiagnostics: ToolDiagnosticsView;
  /** Chat working folder (display only; the native grant owner sets it). */
  workingFolder: string | null;
  /** False in the generic chat space — memory is project-only (Swift `memoryEnabled`). */
  memoryEnabled: boolean;
  needsFreshSnapshot: boolean;
  invalidatedReason: string | null;
}

export const INITIAL_CHAT_STREAM_STATE: ChatStreamState = {
  connectionId: null,
  runtimeInstanceId: null,
  sessionId: null,
  lastDeliveryIndex: -1,
  messages: [],
  liveTurn: null,
  streamingText: null,
  streamingReasoning: null,
  scalars: {},
  todos: [],
  workspaceRoot: null,
  workspaceSummary: "",
  workspaceFilesRevision: 0,
  providerHealth: null,
  providerCatalogStatus: [],
  connectedProviders: null,
  localEngine: null,
  unavailableModels: [],
  modelChoices: null,
  transcriptOlderAvailable: false,
  sessionChatMcpServers: [],
  toolDiagnostics: EMPTY_TOOL_DIAGNOSTICS,
  workingFolder: null,
  memoryEnabled: true,
  needsFreshSnapshot: false,
  invalidatedReason: null
};

function readMessages(value: unknown): WireMessage[] | null {
  if (!Array.isArray(value)) return null;
  const out: WireMessage[] = [];
  for (const item of value) {
    if (!hasWireId(item) || typeof (item as { order?: unknown }).order !== "number") return null;
    out.push(item as WireMessage);
  }
  return out;
}

interface SnapshotRead {
  messages: WireMessage[];
  liveTurn: WireLiveTurn | null;
  streamingText: string | null;
  streamingReasoning: string | null;
  scalars: Scalars;
  todos: TodoItemView[];
  workspaceRoot: string | null;
  workspaceSummary: string;
  workspaceFilesRevision: number;
  providerHealth: string | null;
  providerCatalogStatus: ProviderCatalogStatusRow[];
  connectedProviders: ConnectedProviderRow[] | null;
  localEngine: LocalEngineStatus | null;
  unavailableModels: UnavailableModelRef[];
  modelChoices: ModelChoiceRef[] | null;
  transcriptOlderAvailable: boolean | null;
  /** Session composer MCP pins — a full-snapshot field, never patched. */
  sessionChatMcpServers: string[];
  toolDiagnostics: ToolDiagnosticsView;
  /** Chat working folder (display only; the native grant owner sets it). */
  workingFolder: string | null;
  memoryEnabled: boolean;
  runtimeInstanceId: string;
  sessionId: string | null;
}

function readRevision(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function readSnapshot(data: unknown): SnapshotRead | null {
  if (!isRecord(data)) return null;
  const messages = readMessages(data.messages);
  if (messages === null) return null;
  const liveTurn = readWireLiveTurn(data.liveTurnPresentation);
  if (liveTurn === "malformed") return null;
  for (const key of ["streamingText", "streamingReasoning"] as const) {
    const value = data[key];
    if (value !== undefined && value !== null && typeof value !== "string") return null;
  }
  if (typeof data.runtimeInstanceId !== "string" || data.runtimeInstanceId.length === 0) {
    return null;
  }
  const scalars: Scalars = {};
  for (const key of [...PATCHABLE_SCALAR_KEYS, ...SNAPSHOT_SCALAR_KEYS]) {
    const value = data[key];
    if (value !== undefined && value !== null) scalars[key] = value;
  }
  const older = data.transcriptOlderAvailable;
  const pins = (raw: unknown): string[] =>
    Array.isArray(raw) ? raw.filter((entry): entry is string => typeof entry === "string") : [];
  return {
    messages,
    liveTurn,
    streamingText: typeof data.streamingText === "string" ? data.streamingText : null,
    streamingReasoning:
      typeof data.streamingReasoning === "string" ? data.streamingReasoning : null,
    scalars,
    todos: readTodos(data.todos),
    workspaceRoot: typeof data.workspaceRoot === "string" ? data.workspaceRoot : null,
    workspaceSummary: typeof data.workspaceSummary === "string" ? data.workspaceSummary : "",
    workspaceFilesRevision: readRevision(data.workspaceFilesRevision) ?? 0,
    providerHealth: typeof data.providerHealth === "string" ? data.providerHealth : null,
    providerCatalogStatus: readProviderCatalogStatus(data.providerCatalogStatus),
    connectedProviders: readConnectedProviders(data.connectedProviders),
    localEngine: readLocalEngine(data.localEngine),
    unavailableModels: readUnavailableModels(data.unavailableModels),
    modelChoices: readModelChoices(data.modelChoices),
    transcriptOlderAvailable: typeof older === "boolean" ? older : null,
    sessionChatMcpServers: pins(data.sessionChatMcpServers),
    toolDiagnostics: readToolDiagnostics(data.toolDiagnostics),
    workingFolder: typeof data.workingFolder === "string" ? data.workingFolder : null,
    memoryEnabled: data.memoryEnabled !== false,
    runtimeInstanceId: data.runtimeInstanceId,
    sessionId: typeof data.sessionId === "string" && data.sessionId ? data.sessionId : null
  };
}

const STREAM_BODY_LABEL = { streamingReasoning: "reasoning", streamingText: "text" } as const;

/**
 * Cumulative streaming bodies (`streamingReasoning`, `streamingText`) share one
 * wire shape: `<key>Append` concatenates growth, a full `<key>` replaces or
 * clears. The runtime never sends both for one key in a single patch.
 */
function applyStreamBody(
  current: string | null,
  patch: Record<string, unknown>,
  key: keyof typeof STREAM_BODY_LABEL
): { value: string | null } | { invalid: string } {
  const label = STREAM_BODY_LABEL[key];
  let value = current;
  const append = patch[`${key}Append`];
  if (append !== undefined) {
    if (typeof append !== "string") return { invalid: `malformed-${label}-append` };
    // An append with no accumulated base would fabricate a partial body as
    // complete. The server always ships a full value after a clear, so a
    // missing base means a lost frame — invalidate instead.
    if (value === null) return { invalid: `${label}-append-without-base` };
    value = value + append;
  }
  const full = patch[key];
  if (full !== undefined) {
    if (full !== null && typeof full !== "string") return { invalid: `malformed-${label}-replace` };
    value = full;
  }
  return { value };
}

function invalidate(state: ChatStreamState, index: number, reason: string): ChatStreamState {
  return {
    ...state,
    lastDeliveryIndex: index,
    needsFreshSnapshot: true,
    invalidatedReason: reason
  };
}

/** A full frame replaces the whole state, except transcript rows older than its window. */
function applySnapshot(
  state: ChatStreamState,
  event: RuntimeStreamEvent,
  snapshot: SnapshotRead
): ChatStreamState {
  const sameChat = snapshot.sessionId !== null && snapshot.sessionId === state.sessionId;
  const olderAvailable = snapshot.transcriptOlderAvailable ?? false;
  const messages = sameChat
    ? applyWireFrameMessages(state.messages, snapshot.messages, olderAvailable)
    : snapshot.messages;
  // Older pages already loaded to the start stay loaded; the window's flag would re-arm them.
  const exhausted =
    sameChat && !state.transcriptOlderAvailable && messages.length > snapshot.messages.length;
  return {
    connectionId: event.connectionId,
    runtimeInstanceId: snapshot.runtimeInstanceId,
    sessionId: snapshot.sessionId,
    lastDeliveryIndex: event.deliveryIndex,
    messages,
    liveTurn: snapshot.liveTurn,
    streamingText: snapshot.streamingText,
    streamingReasoning: snapshot.streamingReasoning,
    scalars: snapshot.scalars,
    todos: snapshot.todos,
    workspaceRoot: snapshot.workspaceRoot,
    workspaceSummary: snapshot.workspaceSummary,
    workspaceFilesRevision: snapshot.workspaceFilesRevision,
    providerHealth: snapshot.providerHealth,
    providerCatalogStatus: snapshot.providerCatalogStatus,
    connectedProviders: snapshot.connectedProviders,
    localEngine: snapshot.localEngine,
    unavailableModels: snapshot.unavailableModels,
    modelChoices: snapshot.modelChoices,
    transcriptOlderAvailable: olderAvailable && !exhausted,
    sessionChatMcpServers: snapshot.sessionChatMcpServers,
    toolDiagnostics: snapshot.toolDiagnostics,
    workingFolder: snapshot.workingFolder,
    memoryEnabled: snapshot.memoryEnabled,
    needsFreshSnapshot: false,
    invalidatedReason: null
  };
}

/**
 * Apply one ordered wire event. Returns the input state reference when the
 * frame is ignored (stale duplicate, foreign connection, non-transcript kind
 * after index accounting) so external-store subscribers can bail out.
 */
/** The provider rows a state patch carries; a key the patch leaves out keeps its value. */
function patchedProviders(
  state: ChatStreamState,
  patch: Record<string, unknown>
): Pick<ChatStreamState, "providerCatalogStatus" | "connectedProviders" | "localEngine"> {
  return {
    providerCatalogStatus:
      patch.providerCatalogStatus === undefined
        ? state.providerCatalogStatus
        : readProviderCatalogStatus(patch.providerCatalogStatus),
    connectedProviders:
      patch.connectedProviders === undefined
        ? state.connectedProviders
        : readConnectedProviders(patch.connectedProviders),
    localEngine:
      patch.localEngine === undefined ? state.localEngine : readLocalEngine(patch.localEngine)
  };
}

export function applyStreamEvent(
  state: ChatStreamState,
  event: RuntimeStreamEvent
): ChatStreamState {
  // A foreign connection's frames are never merged into this stream. Only a
  // fresh `state` snapshot may adopt a new connection (reconnect barrier).
  if (state.connectionId !== null && event.connectionId !== state.connectionId) {
    if (event.kind !== "state") return state;
    const snapshot = readSnapshot(event.data);
    if (snapshot === null) {
      return invalidate(state, state.lastDeliveryIndex, "malformed-snapshot");
    }
    return applySnapshot(state, event, snapshot);
  }

  // Stale duplicates (retried bridge delivery) apply at most once.
  if (event.deliveryIndex <= state.lastDeliveryIndex) return state;

  // No base yet: only a snapshot can start the stream. Anything else means the
  // attach snapshot was lost — invalidate and wait for a fresh one rather than
  // building a partial transcript.
  if (state.connectionId === null) {
    if (event.kind !== "state") {
      return {
        ...state,
        connectionId: event.connectionId,
        lastDeliveryIndex: event.deliveryIndex,
        needsFreshSnapshot: true,
        invalidatedReason: "patch-without-base"
      };
    }
    const snapshot = readSnapshot(event.data);
    if (snapshot === null) {
      return invalidate(state, event.deliveryIndex, "malformed-snapshot");
    }
    return applySnapshot(state, event, snapshot);
  }

  // While invalidated, ignore everything until a fresh snapshot arrives.
  if (state.needsFreshSnapshot) {
    if (event.kind !== "state") return state;
    const snapshot = readSnapshot(event.data);
    if (snapshot === null) {
      return invalidate(state, event.deliveryIndex, "malformed-snapshot");
    }
    return applySnapshot(state, event, snapshot);
  }

  // Index gap: a frame was lost between bridge and reducer. Never apply later
  // frames over the hole — invalidate and wait for a fresh snapshot.
  if (event.deliveryIndex > state.lastDeliveryIndex + 1) {
    return invalidate(state, event.deliveryIndex, "frame-gap");
  }

  switch (event.kind) {
    case "state": {
      const snapshot = readSnapshot(event.data);
      if (snapshot === null) {
        return invalidate(state, event.deliveryIndex, "malformed-snapshot");
      }
      return applySnapshot(state, event, snapshot);
    }
    case "statePatch": {
      if (!isRecord(event.data)) {
        return invalidate(state, event.deliveryIndex, "malformed-patch");
      }
      const patch = event.data;
      let messages = state.messages;
      let liveTurn = state.liveTurn;
      let streamingText = state.streamingText;
      let streamingReasoning = state.streamingReasoning;
      const todos = patch.todos === undefined ? state.todos : readTodos(patch.todos);
      const workspaceSummary =
        patch.workspaceSummary === undefined
          ? state.workspaceSummary
          : typeof patch.workspaceSummary === "string"
            ? patch.workspaceSummary
            : "";
      const toolDiagnostics =
        patch.toolDiagnostics === undefined
          ? state.toolDiagnostics
          : readToolDiagnostics(patch.toolDiagnostics);
      let transcriptOlderAvailable = state.transcriptOlderAvailable;

      if (patch.messagesDelta !== undefined) {
        const delta = readWireMessagesDelta(patch.messagesDelta);
        if (delta === null) {
          return invalidate(state, event.deliveryIndex, "malformed-messages-delta");
        }
        messages = applyWireMessagesDelta(messages, delta);
      }
      if (patch.liveTurnPresentation !== undefined) {
        const turn = readWireLiveTurn(patch.liveTurnPresentation);
        if (turn === "malformed") {
          return invalidate(state, event.deliveryIndex, "malformed-live-turn");
        }
        liveTurn = turn;
      }
      if (patch.liveTurnDelta !== undefined) {
        const delta = readWireLiveTurnDelta(patch.liveTurnDelta);
        if (delta === null) {
          return invalidate(state, event.deliveryIndex, "malformed-live-turn-delta");
        }
        liveTurn = applyWireLiveTurnDelta(liveTurn, delta);
      }
      const reasoning = applyStreamBody(streamingReasoning, patch, "streamingReasoning");
      if ("invalid" in reasoning) return invalidate(state, event.deliveryIndex, reasoning.invalid);
      streamingReasoning = reasoning.value;
      const text = applyStreamBody(streamingText, patch, "streamingText");
      if ("invalid" in text) return invalidate(state, event.deliveryIndex, text.invalid);
      streamingText = text.value;
      const scalars = patchScalars(state.scalars, patch);
      if (typeof patch.transcriptOlderAvailable === "boolean") {
        transcriptOlderAvailable = patch.transcriptOlderAvailable;
      }
      const workspaceFilesRevision =
        readRevision(patch.workspaceFilesRevision) ?? state.workspaceFilesRevision;

      return {
        ...state,
        lastDeliveryIndex: event.deliveryIndex,
        messages,
        liveTurn,
        streamingText,
        streamingReasoning,
        scalars,
        todos,
        workspaceSummary,
        ...patchedProviders(state, patch),
        toolDiagnostics,
        transcriptOlderAvailable,
        workspaceFilesRevision
      };
    }
    default: {
      // Notification frames share the ordered stream: consume the index so a
      // later transcript frame does not look like a gap.
      return { ...state, lastDeliveryIndex: event.deliveryIndex };
    }
  }
}
