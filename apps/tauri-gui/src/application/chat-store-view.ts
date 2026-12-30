/**
 * Chat store view projection: immutable snapshot types, the pure
 * snapshot-peek helpers and the stream-event → view projection. Extracted from `chat-store.ts` to hold the module
 * target — orchestration (transport, caches, commands) stays there.
 */

import {
  INITIAL_CHAT_STREAM_STATE,
  type ChatStreamState,
  type PatchableScalarKey,
  type WireMessage
} from "./chat-stream-reducer.js";
import type { RuntimeFailureCode } from "../domain/runtime-failure.js";
import type { RuntimeStreamEvent } from "@mokun/runtime/ipc/browser";
import {
  readPendingPermission,
  readPendingUserInput,
  samePendingPermission,
  samePendingUserInput,
  type PendingPermissionView,
  type PendingUserInputView
} from "./interaction-store.js";
import {
  EMPTY_COMPOSER_QUEUE,
  readComposerQueue,
  type ComposerQueueItemView
} from "./composer-queue.js";
import {
  EMPTY_SESSION_ACTIVITY,
  readSessionActivity,
  type SessionActivityMap
} from "./session-activity.js";
import {
  DEFAULT_APPROVAL_MODE,
  readApprovalMode,
  type ApprovalMode
} from "../domain/approval-mode.js";
import { isRecord } from "../domain/is-record.js";

export type { PendingPermissionView, PendingUserInputView } from "./interaction-store.js";
export type { SessionActivityMap, SessionActivityView } from "./session-activity.js";

export type StoreConnectionStatus =
  "idle" | "connecting" | "ready" | "reconnecting" | "failed" | "incompatible" | "stopped";

export interface ArchivedWindow {
  sessionId: string;
  messages: WireMessage[];
  olderAvailable: boolean;
}

export interface SnapshotModels {
  activeModel: string | null;
  /** Provider of the chat's own pick; null from runtimes without per-chat picks. */
  activeProvider: string | null;
  /** The chat's own thinking level (an agent run's); null = the app setting applies. */
  chatThinkingMode: string | null;
  /** The level the runtime runs the active model at (the stored choice clamped to its levels); null before the first snapshot. */
  chatThinkingEffective: string | null;
  availableModels: string[];
}

export const INITIAL_SNAPSHOT_MODELS: SnapshotModels = {
  activeModel: null,
  activeProvider: null,
  chatThinkingMode: null,
  chatThinkingEffective: null,
  availableModels: []
};

export interface ChatStoreView {
  stream: ChatStreamState;
  /**
   * The runtime's focused chat from the latest snapshot (null until the first
   * one). The client displays exactly this chat and stamps it on
   * session-scoped actions; other live chats run in the background.
   */
  focusedSessionId: string | null;
  /** Every live chat's status (runtime `sessionActivity`, focused one included). */
  sessionActivity: SessionActivityMap;
  archived: ArchivedWindow | null;
  /** Bumped on every detail invalidation so memoized detail drops. */
  detailsVersion: number;
  /**
   * Queued follow-ups (FIFO) from the latest snapshot. Full-snapshot field
   * only — the patch plane never carries it (any change forces a full `state`).
   */
  composerQueue: ReadonlyArray<ComposerQueueItemView>;
  /**
   * Session approval mode from the latest snapshot (full-snapshot field;
   * missing/unknown = `accept-edits`). Switched via `setApprovalMode`.
   */
  approvalMode: ApprovalMode;
  /**
   * The focused chat is incognito (never saved, purged when focus leaves it —
   * runtime `sessions/incognito-sessions.ts`). Full-snapshot field: it changes
   * only together with `sessionId`.
   */
  incognito: boolean;
  /** Reactive transport projection for composer/top-bar gating. */
  connection: StoreConnectionStatus;
  /** Why a failed connect could not join the folder's runtime; null otherwise. */
  connectionFailure: RuntimeFailureCode | null;
  /** The person put this folder's runtime to sleep: not connected, and nothing failed. */
  asleep?: boolean;
  /** The connected runtime was started by another client. */
  runtimeAttached: boolean;
  /**
   * Model identity from the latest snapshot (settings read path). Secrets
   * never travel here — provider keys stay in the native credential store.
   */
  models: SnapshotModels;
  /** Blocking permission/tool prompt from the latest snapshot or patch, if any. */
  pendingPermission: PendingPermissionView | null;
  /** Blocking user-input prompt from the latest snapshot, if any. */
  pendingUserInput: PendingUserInputView | null;
  /**
   * Latest `runtimeError` notification. Point-in-time delivery, not snapshot
   * state: adopted on arrival, cleared on dismiss or connection change.
   */
  lastRuntimeError: RuntimeErrorView | null;
  /** Counts `sessionListUpdated` frames: the runtime changed the session catalog itself. */
  sessionListRevision: number;
}

/**
 * The stream fields that change on (almost) every patch while a turn streams.
 * The app shell never reads them: the transcript subscribes to the full view,
 * and a shell hook that needs one derives a small value with `useChatSelector`.
 */
type HotStreamKey =
  "liveTurn" | "streamingText" | "streamingReasoning" | "lastDeliveryIndex" | "scalars";

/** The scalars the shell reads; telemetry scalars (tokens/s, context, ledger) stay out. */
export const SHELL_SCALAR_KEYS = [
  "generating",
  "canResumeGeneration",
  "browserPane",
  "folderIndexProgress",
  // Agent runs waiting on the user and next runs (decoded by `domain/agents.ts`).
  "agentsStatus",
  // The sidebar's done dots (folded into the rows by `withUnseenCompletions`).
  "unseenCompletions",
  // The Changes list re-reads when the strip's counts move.
  "gitStrip"
] as const satisfies readonly PatchableScalarKey[];

export type ShellScalars = Partial<Record<(typeof SHELL_SCALAR_KEYS)[number], unknown>>;

/** `ChatStoreView` minus the per-token fields: what the app root subscribes to. */
export interface ShellChatView extends Omit<ChatStoreView, "stream"> {
  stream: Omit<ChatStreamState, HotStreamKey> & { scalars: ShellScalars };
}

export function selectShellView(view: ChatStoreView): ShellChatView {
  const { liveTurn, streamingText, streamingReasoning, lastDeliveryIndex, scalars, ...stream } =
    view.stream;
  void liveTurn;
  void streamingText;
  void streamingReasoning;
  void lastDeliveryIndex;
  const shellScalars: ShellScalars = {};
  for (const key of SHELL_SCALAR_KEYS) {
    if (scalars[key] !== undefined) shellScalars[key] = scalars[key];
  }
  return { ...view, stream: { ...stream, scalars: shellScalars } };
}

function shallowEqual(a: object, b: object): boolean {
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => Object.is(left[key], right[key]))
  );
}

/** Two shell projections are equal when every field (and every shell scalar) is the same reference. */
export function sameShellView(a: ShellChatView, b: ShellChatView): boolean {
  const { stream: streamA, ...restA } = a;
  const { stream: streamB, ...restB } = b;
  const { scalars: scalarsA, ...fieldsA } = streamA;
  const { scalars: scalarsB, ...fieldsB } = streamB;
  return (
    shallowEqual(restA, restB) && shallowEqual(fieldsA, fieldsB) && shallowEqual(scalarsA, scalarsB)
  );
}

export interface RuntimeErrorView {
  category: string;
  message: string;
  timestamp: number;
}

export const INITIAL_CHAT_STORE_VIEW: ChatStoreView = {
  stream: INITIAL_CHAT_STREAM_STATE,
  focusedSessionId: null,
  sessionActivity: EMPTY_SESSION_ACTIVITY,
  archived: null,
  detailsVersion: 0,
  composerQueue: EMPTY_COMPOSER_QUEUE,
  approvalMode: DEFAULT_APPROVAL_MODE,
  incognito: false,
  connection: "idle",
  connectionFailure: null,
  runtimeAttached: false,
  models: INITIAL_SNAPSHOT_MODELS,
  pendingPermission: null,
  pendingUserInput: null,
  lastRuntimeError: null,
  sessionListRevision: 0
};

/** Validate a `runtimeError` notification payload for the banner. */
export function readRuntimeError(data: unknown): RuntimeErrorView | null {
  if (typeof data !== "object" || data === null) return null;
  const record = data as Record<string, unknown>;
  if (typeof record.category !== "string" || typeof record.message !== "string") return null;
  return {
    category: record.category,
    message: record.message,
    timestamp: typeof record.timestamp === "number" ? record.timestamp : 0
  };
}

export function sameRuntimeError(a: RuntimeErrorView | null, b: RuntimeErrorView | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.category === b.category && a.message === b.message && a.timestamp === b.timestamp;
}

export function readSnapshotModels(
  data: Record<string, unknown>,
  current: SnapshotModels
): SnapshotModels {
  const active = typeof data.activeModel === "string" ? data.activeModel : null;
  const provider =
    typeof data.activeProvider === "string" && data.activeProvider.trim()
      ? data.activeProvider.trim()
      : null;
  // A snapshot is the whole state: an absent or malformed model field clears.
  const available = Array.isArray(data.availableModels)
    ? data.availableModels.filter((entry): entry is string => typeof entry === "string")
    : [];
  const next: SnapshotModels = {
    activeModel: active,
    activeProvider: provider,
    chatThinkingMode: typeof data.chatThinkingMode === "string" ? data.chatThinkingMode : null,
    chatThinkingEffective:
      typeof data.chatThinkingEffective === "string" ? data.chatThinkingEffective : null,
    availableModels: available
  };
  if (
    next.activeModel === current.activeModel &&
    next.activeProvider === current.activeProvider &&
    next.chatThinkingMode === current.chatThinkingMode &&
    next.chatThinkingEffective === current.chatThinkingEffective &&
    sameStrings(next.availableModels, current.availableModels)
  ) {
    return current;
  }
  return next;
}

function sameStrings(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((entry, index) => entry === b[index]);
}

export interface StreamProjection {
  /** The next view; the same reference when the event changed nothing. */
  view: ChatStoreView;
  /** A snapshot moved focus to another chat (its cached details are stale). */
  focusedSessionChanged: boolean;
  /** A snapshot arrived on a new connection (connection-scoped caches retire). */
  connectionChanged: boolean;
}

/**
 * Project one stream event (already folded into `nextStream`) onto the view.
 * Pure: the store applies the cache effects the result names.
 */
export function projectStreamEvent(
  view: ChatStoreView,
  event: RuntimeStreamEvent,
  nextStream: ChatStreamState
): StreamProjection {
  let {
    focusedSessionId,
    sessionActivity,
    archived,
    composerQueue,
    approvalMode,
    incognito,
    models,
    pendingPermission,
    pendingUserInput,
    lastRuntimeError,
    sessionListRevision
  } = view;
  let focusedSessionChanged = false;
  let connectionChanged = false;

  // Snapshots and patches both land in `scalars`; re-read only on change.
  if (nextStream.scalars.sessionActivity !== view.stream.scalars.sessionActivity) {
    sessionActivity = readSessionActivity(nextStream.scalars.sessionActivity, sessionActivity);
  }
  if (nextStream.scalars.composerQueue !== view.stream.scalars.composerQueue) {
    composerQueue = readComposerQueue(nextStream.scalars.composerQueue, composerQueue);
  }

  if (event.kind === "statePatch") {
    const effective = nextStream.scalars.chatThinkingEffective;
    if (effective !== view.stream.scalars.chatThinkingEffective) {
      const level = typeof effective === "string" ? effective : null;
      if (level !== models.chatThinkingEffective) {
        models = { ...models, chatThinkingEffective: level };
      }
    }
  }

  if (event.kind === "sessionListUpdated") sessionListRevision += 1;
  if (event.kind === "runtimeError") {
    const parsed = readRuntimeError(event.data);
    if (parsed && !sameRuntimeError(parsed, lastRuntimeError)) lastRuntimeError = parsed;
  }

  // Both asks live in `scalars`, which a snapshot replaces whole (an omitted
  // key is cleared) and a patch merges (explicit null clears); re-read only
  // on change, so a frame the reducer ignored leaves them as they were.
  if (nextStream.scalars.pendingPermission !== view.stream.scalars.pendingPermission) {
    const parsed = readPendingPermission(nextStream.scalars.pendingPermission);
    if (!samePendingPermission(parsed, pendingPermission)) pendingPermission = parsed;
  }
  if (nextStream.scalars.pendingUserInput !== view.stream.scalars.pendingUserInput) {
    const parsed = readPendingUserInput(nextStream.scalars.pendingUserInput);
    if (!samePendingUserInput(parsed, pendingUserInput)) pendingUserInput = parsed;
  }

  if (event.kind === "state" && isRecord(event.data)) {
    const sessionId = event.data.sessionId;
    if (typeof sessionId === "string" && sessionId.length > 0 && sessionId !== focusedSessionId) {
      focusedSessionId = sessionId;
      archived = null;
      focusedSessionChanged = true;
    }
    approvalMode = readApprovalMode(event.data.approvalMode);
    incognito = event.data.incognito === true;
    models = readSnapshotModels(event.data, models);
    // A snapshot adopted from a new connection also retires the old
    // connection's error banner.
    if (view.stream.connectionId !== nextStream.connectionId) {
      lastRuntimeError = null;
      connectionChanged = true;
    }
  }

  const detailsInvalidated = focusedSessionChanged || connectionChanged;
  if (
    !detailsInvalidated &&
    nextStream === view.stream &&
    focusedSessionId === view.focusedSessionId &&
    sessionActivity === view.sessionActivity &&
    composerQueue === view.composerQueue &&
    approvalMode === view.approvalMode &&
    incognito === view.incognito &&
    models === view.models &&
    pendingPermission === view.pendingPermission &&
    pendingUserInput === view.pendingUserInput &&
    lastRuntimeError === view.lastRuntimeError &&
    sessionListRevision === view.sessionListRevision
  ) {
    return { view, focusedSessionChanged, connectionChanged };
  }
  return {
    view: {
      ...view,
      stream: nextStream,
      focusedSessionId,
      sessionActivity,
      archived,
      detailsVersion: detailsInvalidated ? view.detailsVersion + 1 : view.detailsVersion,
      composerQueue,
      approvalMode,
      incognito,
      models,
      pendingPermission,
      pendingUserInput,
      lastRuntimeError,
      sessionListRevision
    },
    focusedSessionChanged,
    connectionChanged
  };
}
