/**
 * The `statePatch` wire diff: which snapshot keys are patchable and how two
 * broadcast snapshots reduce to a lightweight patch (or a full-state fallback).
 */
import type { StateSnapshot } from "./state-snapshot-types.js";
import {
  diffMessagesDelta,
  diffMessagesDeltaDetailed,
  removeDeletedRows,
  type MessagesDelta,
  type MessagesWindow
} from "./messages-delta.js";
import { diffLiveTurnPresentation, type LiveTurnDelta } from "./live-turn-delta.js";
import type { FullStateFallbackDiagnosis } from "./broadcast-fallback-plane.js";
import type { LiveTurnPresentation } from "../contracts/presentation-types.js";
import { diffStreamingReasoningWire, diffStreamingTextWire } from "../agent/live-reasoning-rail.js";

export type LightweightStatePatch = Partial<
  Pick<
    StateSnapshot,
    | "generating"
    | "generationPhase"
    | "generationNotice"
    | "generationFailureKind"
    | "companionMood"
    | "canResumeGeneration"
    | "resumeUnavailableReason"
    | "streamingText"
    | "streamingReasoning"
    | "liveTurnPresentation"
    | "toolCallRecords"
    | "harnessObservability"
    | "harnessInlineNotice"
    | "promptProgress"
    | "tokensPerSecond"
    | "cacheHitRatio"
    | "completionTokens"
    | "taskBudget"
    | "usageLedger"
    | "isLoading"
    | "contextTokens"
    | "contextUsageLevel"
    | "contextBreakdown"
    | "activeTool"
    | "activeToolCallId"
    | "transcriptOlderAvailable"
    | "activeSubAgents"
    | "workspaceFilesRevision"
    | "folderIndexProgress"
    | "designSystemImportProgress"
    | "sessionActivity"
    | "unseenCompletions"
    | "composerQueue"
    | "todos"
    | "pendingPermission"
    | "submitTopic"
    | "talk"
    | "gitStrip"
    | "browserPane"
    | "conversationOutline"
    | "agentsStatus"
    | "providerCatalogStatus"
    | "connectedProviders"
    | "localEngine"
    | "mcpConnected"
    | "mcpTotal"
    | "activeTodoObligationEpochId"
    | "toolDiagnostics"
    | "attachments"
    | "maxContextTokens"
    | "contextWindowSource"
    | "workspaceSummary"
    | "chatThinkingEffective"
  >
> & {
  /**
   * Incremental transcript update — replaces shipping the full `messages`
   * array on every tool/assistant mutation during generation.
   */
  messagesDelta?: MessagesDelta | null;
  /**
   * Incremental live-rail update — replaces shipping the full
   * `liveTurnPresentation` on every step tick.
   */
  liveTurnDelta?: LiveTurnDelta | null;
  /**
   * Append-only growth of `streamingReasoning` — O(Δ) instead of re-shipping
   * the cumulative body on every thinking flush. Client concatenates; full
   * `streamingReasoning` still used for replace / clear / reconnect snapshots.
   */
  streamingReasoningAppend?: string;
  /** Append-only growth of `streamingText`; replace/clear and reconnect use full key. */
  streamingTextAppend?: string;
};

/**
 * Live snapshot fields compared 1:1. `liveTurnPresentation` is handled via
 * `liveTurnDelta` / full replace separately so unchanged steps are not
 * re-serialized.
 */
const LIVE_PATCHABLE_SNAPSHOT_KEYS = [
  "generating",
  "generationPhase",
  "generationNotice",
  "generationFailureKind",
  "companionMood",
  "canResumeGeneration",
  "resumeUnavailableReason",
  "streamingText",
  "streamingReasoning",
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
  "contextUsageLevel",
  "contextBreakdown",
  "activeTool",
  "activeToolCallId",
  "transcriptOlderAvailable",
  // Sub-agent steps replace this small array per action; as a non-live field
  // it forced a full `state` frame (whole transcript) every time.
  "activeSubAgents",
  // Bumps once per settled burst of disk changes; as a non-live field every
  // agent write would re-ship the whole transcript.
  "workspaceFilesRevision",
  // Ticks ≤4×/s while a folder indexes — same reason as above.
  "folderIndexProgress",
  // Set per phase of a design-system import and cleared at its end; small.
  "designSystemImportProgress",
  // A background chat starting, asking or finishing changes only its row.
  "sessionActivity",
  // Set when a background run completes, cleared when its chat opens.
  "unseenCompletions",
  // Enqueue / steer / remove during a run touch only this small list; as a
  // non-live field every queue change would re-ship the whole transcript.
  "composerQueue",
  // Every todo update replaces this list; as a non-live field each one would
  // re-ship the whole transcript.
  "todos",
  // Set and cleared per permission ask (`null` clears); same reason as above.
  "pendingPermission",
  // Set once per submit (what it is about); must not re-ship the transcript.
  "submitTopic",
  // The being's state (phase, caption, status) moves with speech, not with the transcript.
  "talk",
  // Workbench scalars: a CI tick, a browser navigation or a new chapter must
  // not re-ship the transcript.
  "gitStrip",
  "browserPane",
  "conversationOutline",
  // Waiting runs / next runs change with a run's status, not with a chat's transcript.
  "agentsStatus",
  // Status fields a connect, a catalog probe, a window discovery or a project
  // rescan moves alone; each is small next to the transcript and keeps its
  // reference while its value is unchanged (`snapshotIdentity`, or a primitive).
  "providerCatalogStatus",
  "connectedProviders",
  "localEngine",
  "mcpConnected",
  "mcpTotal",
  "activeTodoObligationEpochId",
  "toolDiagnostics",
  "attachments",
  "maxContextTokens",
  "contextWindowSource",
  "workspaceSummary",
  // A thinking pick moves only this level; as a non-live field it re-shipped the transcript.
  "chatThinkingEffective"
] as const satisfies ReadonlyArray<keyof StateSnapshot>;

/**
 * Keys the client may receive in a `statePatch`.
 *
 * Mirrored in `contracts/agent-state-patchable-keys.json`, which the Swift
 * client's `AgentStatePatchPlane` asserts against. Adding a key here without
 * adding it there means the GUI silently stops updating that field.
 */
export const PATCHABLE_STATE_KEYS: ReadonlyArray<keyof LightweightStatePatch> = [
  ...LIVE_PATCHABLE_SNAPSHOT_KEYS,
  "liveTurnPresentation",
  "messagesDelta",
  "liveTurnDelta",
  "streamingReasoningAppend",
  "streamingTextAppend"
];

/** HTTP `getState` response header carrying the baseline revision the snapshot equals. */
export const STATE_REV_HEADER = "X-Mokun-State-Rev";

/**
 * Wire envelope of a full `state` frame. `rev` is the revision of the language
 * baseline this frame (re)sets; a client without the field treats frames as unversioned.
 */
export function stateFrameJson(data: unknown, rev: number): string {
  return JSON.stringify({ type: "state", rev, data });
}

/**
 * Wire envelope of a `statePatch`: it applies only to a client holding revision
 * `baseRev` of the chat `sessionId`; a client that does not asks for a resync.
 */
export function statePatchFrameJson(
  patch: LightweightStatePatch,
  rev: number,
  baseRev: number,
  sessionId: string
): string {
  return JSON.stringify({ type: "statePatch", rev, baseRev, sessionId, data: patch });
}

/**
 * Uncapped cumulative streaming bodies. Snapshots carry only the
 * `capCumulativeStreamWire` tail (frame budget for full `state` frames); a
 * trimmed tail is never a prefix of the next one, so diffing snapshots past
 * the cap turned every flush into a ~48 kB replace. Appends diff these instead.
 */
export interface StreamingBodies {
  text: string | null;
  reasoning: string | null;
  /** The whole transcript behind the snapshot's window. */
  transcript?: readonly { id: string }[];
}

/** Keys diffed by a dedicated delta or by the live-field loop; every other changed key forces a full frame. */
const DIFFED_ELSEWHERE_KEYS: ReadonlySet<string> = new Set<string>([
  ...LIVE_PATCHABLE_SNAPSHOT_KEYS,
  "messages",
  "liveTurnPresentation"
]);

/** Non-live snapshot keys whose reference differs, in snapshot key order. */
function changedUnpatchableKeys(previous: StateSnapshot, next: StateSnapshot): string[] {
  const changed: string[] = [];
  for (const key of Object.keys(next) as Array<keyof StateSnapshot>) {
    if (DIFFED_ELSEWHERE_KEYS.has(key)) continue;
    if (previous[key] !== next[key]) changed.push(key);
  }
  return changed;
}

function snapshotWindow(snapshot: StateSnapshot): MessagesWindow {
  return { olderAvailable: snapshot.transcriptOlderAvailable === true };
}

/** The cumulative reasoning and text bodies as append or replace deltas; true when one changed. */
function patchStreamingBodies(
  patch: LightweightStatePatch,
  previous: StateSnapshot,
  next: StateSnapshot,
  bodies: { previous: StreamingBodies | null; next: StreamingBodies } | undefined
): boolean {
  let changed = false;
  const diffBodies = bodies?.previous ? { previous: bodies.previous, next: bodies.next } : null;
  const reasoningDiff = diffStreamingReasoningWire(
    diffBodies ? diffBodies.previous.reasoning : previous.streamingReasoning,
    diffBodies ? diffBodies.next.reasoning : next.streamingReasoning
  );
  switch (reasoningDiff.kind) {
    case "none":
      break;
    case "append":
      patch.streamingReasoningAppend = reasoningDiff.delta;
      changed = true;
      break;
    case "replace":
      // A replace ships a full body — keep it within the frame budget.
      patch.streamingReasoning = diffBodies ? next.streamingReasoning : reasoningDiff.value;
      changed = true;
      break;
  }

  const textDiff = diffStreamingTextWire(
    diffBodies ? diffBodies.previous.text : previous.streamingText,
    diffBodies ? diffBodies.next.text : next.streamingText
  );
  switch (textDiff.kind) {
    case "none":
      break;
    case "append":
      patch.streamingTextAppend = textDiff.delta;
      changed = true;
      break;
    case "replace":
      patch.streamingText = diffBodies ? next.streamingText : textDiff.value;
      changed = true;
      break;
  }

  return changed;
}

export function lightweightPatch(
  previous: StateSnapshot | null,
  next: StateSnapshot,
  bodies?: { previous: StreamingBodies | null; next: StreamingBodies }
): LightweightStatePatch | null {
  if (!previous) return null;

  if (changedUnpatchableKeys(previous, next).length > 0) return null;

  const patch: LightweightStatePatch = {};
  let hasPatch = false;

  if (previous.messages !== next.messages) {
    const delta = diffMessagesDelta(previous.messages, next.messages, snapshotWindow(next));
    if (delta === null) return null;
    removeDeletedRows(delta, bodies?.previous?.transcript, bodies?.next.transcript);
    if (delta.upsert.length > 0 || (delta.removeIds?.length ?? 0) > 0) {
      patch.messagesDelta = delta;
      hasPatch = true;
    }
  }

  const liveDiff = diffLiveTurnPresentation(
    previous.liveTurnPresentation as LiveTurnPresentation | null,
    next.liveTurnPresentation as LiveTurnPresentation | null
  );
  switch (liveDiff.kind) {
    case "none":
      break;
    case "clear":
      patch.liveTurnPresentation = null;
      hasPatch = true;
      break;
    case "full":
      patch.liveTurnPresentation = liveDiff.presentation;
      hasPatch = true;
      break;
    case "delta":
      patch.liveTurnDelta = liveDiff.delta;
      hasPatch = true;
      break;
  }

  for (const key of LIVE_PATCHABLE_SNAPSHOT_KEYS) {
    // Cumulative streaming bodies use append deltas — handled below.
    if (key === "streamingReasoning" || key === "streamingText") continue;
    if (previous[key] !== next[key]) {
      (patch as Record<string, unknown>)[key] = next[key] === undefined ? null : next[key];
      hasPatch = true;
    }
  }

  if (patchStreamingBodies(patch, previous, next, bodies)) hasPatch = true;

  if (!hasPatch) return {};
  return patch;
}

/**
 * Why `lightweightPatch` returned null — used by the Broadcast-Fallback Plane.
 * Mirrors the patch gates so soak logs name the real class, not a symptom.
 */
export function diagnoseFullStateFallback(
  previous: StateSnapshot | null | undefined,
  next: StateSnapshot
): FullStateFallbackDiagnosis {
  if (!previous) return { reason: "no_previous" };

  const [first, ...rest] = changedUnpatchableKeys(previous, next);
  if (first !== undefined) {
    return {
      reason: "unpatchable_field",
      field: first,
      fields: [first, ...rest],
      detail: `snapshot field "${first}" changed`
    };
  }

  if (previous.messages !== next.messages) {
    const { delta, refuseReason } = diffMessagesDeltaDetailed(
      previous.messages,
      next.messages,
      snapshotWindow(next)
    );
    if (delta === null) {
      return {
        reason: "messages_delta_unsafe",
        detail: refuseReason
          ? `messagesDelta refused (${refuseReason})`
          : "messagesDelta refused (collision, reorder, or upsert cap)"
      };
    }
  }

  return {
    reason: "unknown",
    detail: "lightweightPatch returned null without a classified gate"
  };
}
