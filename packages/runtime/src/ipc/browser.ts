/**
 * Browser-safe IPC wire contracts.
 *
 * This module intentionally has no Node imports. Desktop webviews and browser
 * tests consume this entry point; server-side IPC policy remains in protocol.ts
 * and the IPC server.
 */

export type { ShownGenerationPhase } from "../contracts/generation-phase.js";
export type * from "../local-engine/local-library-types.js";
export type { HubAccountStatus } from "../local-engine/hub-account.js";
export type { HubMaker } from "../local-engine/hub-makers.js";
export type { LocalModelChoices, ModelFolderUse } from "../local-engine/local-engine-settings.js";
export type { IpcLocalModelMethods } from "./protocol/local-models.js";

/** How a `statePatch` delta lands on the held state; clients apply it with these. */
export { applyMessagesDelta, type MessagesDelta } from "./messages-delta.js";
export { applyLiveTurnDelta, type LiveTurnDelta } from "./live-turn-delta.js";
export type { LiveTurnPresentation, TurnStepSnapshot } from "../contracts/presentation-types.js";

export interface IpcRequest {
  id: string;
  method: string;
  params?: unknown;
  /**
   * The conversation the action is for (default: the runtime's focused one).
   * Clients send the chat they display so a focus race cannot misroute it.
   */
  sessionId?: string;
}

/**
 * Methods acting on ONE conversation: clients send the displayed chat's id as
 * the envelope `sessionId` for exactly these (runtime `IPC_SESSION_SCOPED_METHODS`,
 * contract `contracts/ipc-session-scoped-methods.json`).
 */
export const IPC_SESSION_SCOPED_METHOD_NAMES = [
  "attach",
  "sendMessage",
  "cancel",
  "resume",
  "clearComposerQueue",
  "updateComposerQueue",
  "steerComposerQueue",
  "setApprovalMode",
  "clearMessages",
  "editUserMessage",
  "regenerateResponse",
  "rewindTo",
  "previewRewind",
  "undoRewind",
  "revertCheckpointFile",
  "undoneCheckpointFiles",
  "fileChangePreview",
  "listWorkspaceFiles",
  "readWorkspaceFile",
  "searchWorkspaceFiles",
  "searchWorkspaceText",
  "workingFolderStatus",
  "resolvePermission",
  "resolvePlanApproval",
  "resolveUserInput",
  "chooseInlineWidgetReply",
  "setTaskMcpServers",
  "setModel",
  "setChatWorkingFolder",
  "patchSessionPins",
  "fetchTurnDetails",
  "fetchMessageDetails",
  "fetchSubAgentChat",
  "stopSubAgent",
  "fetchOlderMessages",
  "saveWhiteboard",
  "workspaceFileOperation",
  "writeWorkspaceFile",
  "getMcpAppView",
  "callMcpAppTool",
  "loadGitCommitFiles",
  "loadGitCommitHunks",
  "draftGitCommitMessage",
  "commitGitFiles",
  "loadGitHistory",
  "loadGitHistoryCommit",
  "revertGitCommit",
  "runGitStripAction",
  "setPullRequestCare",
  "startSideTask",
  "dismissSideTask",
  "updateEmailDraft",
  "resolvePlaces",
  "browserPaneNavigate",
  "browserPaneInput",
  "browserPaneResize",
  "browserPanePick",
  "browserPaneCookies",
  "browserPanePrompt",
  "browserPaneWorkflows",
  "browserPaneRunWorkflow",
  "browserPaneRecord",
  "browserPaneSaveWorkflow",
  "browserPaneStop",
  "browserPaneFindInPage",
  "browserPaneZoom",
  "browserPaneSuggest",
  "browserPaneDevtools",
  "browserPaneDrive",
  "browserPaneLaunchpad",
  "browserPaneStartScript",
  "browserPaneRecentPages",
  "browserPaneDevOrigins",
  "browserPaneRestartTask",
  "browserPaneCompareBefore",
  "requestDesignAction",
  "sendArtifactComments",
  "editDesignPage",
  "listAlikeDesignElements",
  "admitDesignElementReference",
  "reportDesignTiming",
  "listDesignPageVersions",
  "canvasPageKind",
  "compareMockupWithApp",
  "restoreDesignPageVersion",
  "designPageHistory",
  "undoDesignPage",
  "redoDesignPage",
  "previewTakeOver",
  "takeOver",
  "addDesignSystemToLibrary",
  "speechSynthesize",
  "talkStart",
  "talkStop",
  "talkSubmit",
  "talkPlayback",
  "talkInterrupt"
] as const;

/**
 * The stable name of a refusal a client acts on, beside the status `code`:
 * the chat the request names is not open in this runtime, the runtime does not
 * know the method, or it is shutting down (nothing ran; get a runtime again and
 * retry). `message` stays for people and logs.
 */
export type IpcErrorReason = "session_not_open" | "unknown_action" | "runtime_ending";

export interface IpcError {
  code: number;
  message: string;
  reason?: IpcErrorReason;
}

export interface IpcResponse {
  id: string;
  result?: unknown;
  error?: IpcError;
}

export type MokunSurfaceMode = "code" | "chat";

export interface RuntimeConnectionInfo {
  connectionId: string;
  runtimeInstanceId: string;
  buildHash: string;
  protocolVersion: number;
  ownership: "owned" | "attached";
}

export type RuntimeStreamEventKind = "state" | "statePatch" | "sessionListUpdated" | "runtimeError";

export interface RuntimeStreamEvent {
  connectionId: string;
  deliveryIndex: number;
  kind: RuntimeStreamEventKind;
  data: unknown;
}

export type RuntimeTransportLossReason =
  | "socket-closed"
  | "decode-error"
  | "runtime-exit"
  | "queue-overflow"
  | "snapshot-invalid"
  | "snapshot-timeout"
  | "runtime-instance-changed"
  | "connection-error";

export interface RuntimeTransportLoss {
  connectionId: string;
  reason: RuntimeTransportLossReason;
  detail?: string;
}

export type ExecuteOutcome =
  | { kind: "ok"; id: string; result: unknown }
  | { kind: "transportError"; id: string; message: string }
  | { kind: "envelopeError"; id: string; code: number; message: string; reason?: IpcErrorReason };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function decodeIpcResponse(value: unknown): IpcResponse | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || value.id.length === 0) return null;
  const out: IpcResponse = { id: value.id };
  if (value.result !== undefined) out.result = value.result;
  if (value.error !== undefined) {
    if (!isRecord(value.error)) return null;
    if (typeof value.error.code !== "number" || typeof value.error.message !== "string") {
      return null;
    }
    const { code, message, reason } = value.error;
    // A reason of a newer runtime passes through: clients compare the ones they know.
    out.error = {
      code,
      message,
      ...(typeof reason === "string" ? { reason: reason as IpcErrorReason } : {})
    };
  }
  return out;
}

/** Classify a response without replaying a request after an ambiguous failure. */
export function classifyExecuteResult(response: IpcResponse): ExecuteOutcome {
  if (response.error) {
    return {
      kind: "envelopeError",
      id: response.id,
      code: response.error.code,
      message: response.error.message,
      ...(response.error.reason ? { reason: response.error.reason } : {})
    };
  }
  return { kind: "ok", id: response.id, result: response.result };
}

const KNOWN_EVENT_KINDS: ReadonlySet<string> = new Set([
  "state",
  "statePatch",
  "sessionListUpdated",
  "runtimeError"
]);

export function decodeStreamEvent(
  connectionId: string,
  deliveryIndex: number,
  raw: unknown
): RuntimeStreamEvent | null {
  if (!isRecord(raw)) return null;
  const type = raw.type;
  if (typeof type !== "string" || !KNOWN_EVENT_KINDS.has(type)) return null;
  const data = raw.data;
  if ((type === "state" || type === "statePatch") && data === undefined) return null;
  return {
    connectionId,
    deliveryIndex,
    kind: type as RuntimeStreamEventKind,
    data: data === undefined ? { ...raw } : (data ?? null)
  };
}

/**
 * Canonical browser-safe secret-key contract (`settings-redaction` owner; its
 * only value import is the provider registry, itself type-only — safe for
 * webview bundles). The renderer, the native
 * keyring injection path, and tests derive credential keys from this export;
 * GUIs must not mirror their own provider→secret tables.
 */
export {
  API_KEY_FIELDS,
  KEYED_PROVIDER_CREDENTIAL_PREFIX,
  PROVIDER_SECRET_FIELDS,
  customSlotCredentialKey,
  keyedProviderCredentialKey,
  providerCredentialKey
} from "../settings/settings-redaction.js";

/**
 * Limits the runtime enforces and clients pre-check for UX (refusing early
 * saves base64-encoding or reading a file the runtime would reject). Import
 * these; a client keeps no copy of its own.
 */
export { ATTACHMENT_LIMITS } from "../attachments/attachment-limits.js";

/**
 * Absolute ceiling of `readWorkspaceFile` `maxBytes`: a request above it is
 * clamped, a file above it is refused with its size. A full-file viewer asks for
 * exactly this.
 * @provenance cap
 */
export const MAX_READ_MAX_BYTES = 4 * 1024 * 1024;
