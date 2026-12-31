// ---------------------------------------------------------------------------
// IPC server, state wire, companion
// ---------------------------------------------------------------------------
export { IpcServer, type IpcServerDeps } from "./ipc/ipc-server.js";
export type { IpcViewHandle } from "./ipc/ipc-views.js";
export type {
  RuntimeIdentity,
  RuntimeLifecyclePort,
  RuntimeWork
} from "./ipc/runtime-lifecycle-port.js";
export {
  STATE_FRAME_HIGH_WATER_BYTES,
  STATE_FRAME_RESYNC_LOW_WATER_BYTES,
  STATE_FRAME_RESYNC_POLL_MS,
  STATE_FRAME_STUCK_EVICT_MS
} from "./ipc/state-frame-backpressure.js";
export type { IpcSwitchScope, IpcSwitchesWire } from "./contracts/switch-wire.js";
export type * from "./contracts/standing-grants-wire.js";
export type { CompanionAccess, CompanionDevice } from "./ipc/companion-access.js";
export {
  companionSettingsFile,
  createCompanionAccess,
  followAllowCodeChats
} from "./ipc/companion-registry.js";
export { rewindUndoRow } from "./ipc/processors/checkpoint-rewind-undo.js";
export { admitSendOnce } from "./ipc/processors/generation-send.js";
export type { SessionScopedIpcDeps } from "./ipc/ipc-server-deps.js";
export type {
  DiscardSessionWorktreeCode,
  DiscardSessionWorktreeResult,
  MergeSessionWorktreeResult,
  SessionListParams
} from "./ipc/protocol/sessions.js";
export {
  TurnFidelityPlane,
  projectMessagesLightUncached,
  MAX_STEP_ARGS_PREVIEW_CHARS,
  MAX_STEP_REASONING_PREVIEW_CHARS,
  MAX_MESSAGE_REASONING_WIRE_CHARS,
  MAX_PRESENTATION_ARGS_PREVIEW_CHARS,
  MAX_TOOL_TEXT_WIRE_CHARS
} from "./ipc/turn-fidelity-plane.js";
export {
  findTurnInMessages,
  findTurnInSession,
  findMessageReasoningInMessages,
  findMessageReasoningInSession,
  type HeavyTurnDetails,
  type HeavyMessageDetails
} from "./ipc/turn-fidelity-details.js";
export {
  diffMessagesDelta,
  diffMessagesDeltaDetailed,
  applyMessagesDelta,
  MAX_MESSAGE_DELTA_UPSERTS,
  type MessagesDelta,
  type MessagesDeltaRefuseReason
} from "./ipc/messages-delta.js";
export {
  diffLiveTurnPresentation,
  applyLiveTurnDelta,
  MAX_LIVE_TURN_STEP_UPSERTS,
  type LiveTurnDelta
} from "./ipc/live-turn-delta.js";
export {
  liveReasoningRailPreview,
  diffStreamingReasoningWire,
  MAX_LIVE_REASONING_RAIL_CHARS,
  type StreamingReasoningWireDiff
} from "./agent/live-reasoning-rail.js";
export {
  applyTranscriptViewport,
  selectOlderMessagePage,
  WIRE_MESSAGE_VIEWPORT,
  WIRE_OLDER_MESSAGES_PAGE
} from "./ipc/transcript-viewport.js";
export { projectToolCallRecordsLight } from "./ipc/tool-call-records-wire.js";
export {
  commitAllGitFiles,
  worktreeDiscardNotice,
  worktreeMergeNotice
} from "./ipc/workspace-git-commit.js";
export {
  loadWorkspaceGitChanges,
  discardWorkspaceGitFile,
  discardWorkspaceGitHunk,
  type WorkspaceDiffFile
} from "./ipc/workspace-git-inspector.js";
export { workspaceSearchCandidates } from "./ipc/workspace-file-search.js";
export {
  GitStripMonitor,
  readGitStripLocal,
  type GitStripSnapshot
} from "./ipc/workspace-git-strip.js";
