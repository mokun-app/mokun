/**
 * Who reads each key of the runtime's state snapshot in the Tauri client.
 *
 * `snapshot-key-ownership.inventory.test.ts` enumerates `StateSnapshot` and the
 * patchable-keys contract and fails when a runtime key has no row here, so a
 * new field is a decision (read it, or say why not) instead of a silent drop.
 */
import type { ChatStreamState, ScalarKey } from "./chat-stream-reducer.js";
import type { ChatStoreView } from "./chat-store-view.js";

export type KeyOwner =
  /** Kept in `ChatStreamState.scalars` and read from there by a view. */
  | { kind: "scalar"; key: ScalarKey }
  /** A dedicated `ChatStreamState` field. */
  | { kind: "stream"; field: keyof ChatStreamState }
  /** Projected onto a `ChatStoreView` field. */
  | { kind: "view"; field: keyof ChatStoreView }
  /** Read by the transport, before the stream. */
  | { kind: "transport"; reader: string }
  /** Deliberately unread; `gap` marks what the Mac shows and Tauri should. */
  | { kind: "notShown"; reason: string; gap?: boolean; storedIn?: keyof ChatStreamState };

const scalar = (key: ScalarKey): KeyOwner => ({ kind: "scalar", key });
const stream = (field: keyof ChatStreamState): KeyOwner => ({ kind: "stream", field });
const view = (field: keyof ChatStoreView): KeyOwner => ({ kind: "view", field });
const notShown = (reason: string): KeyOwner => ({ kind: "notShown", reason });

export const SNAPSHOT_KEY_OWNERS: Readonly<Record<string, KeyOwner>> = {
  runtimeInstanceId: stream("runtimeInstanceId"),
  uiLocale: { kind: "transport", reader: "tauri-transport.ts" },
  messages: stream("messages"),
  transcriptOlderAvailable: stream("transcriptOlderAvailable"),
  attachments: notShown("composer rows come from attachment-store (attach/detach replies)"),
  activeModel: view("models"),
  activeProvider: view("models"),
  chatThinkingMode: view("models"),
  chatThinkingEffective: view("models"),
  providerHealth: stream("providerHealth"),
  mcpConnected: scalar("mcpConnected"),
  mcpTotal: scalar("mcpTotal"),
  generating: scalar("generating"),
  generationPhase: scalar("generationPhase"),
  generationNotice: scalar("generationNotice"),
  generationFailureKind: scalar("generationFailureKind"),
  companionMood: scalar("companionMood"),
  talk: scalar("talk"),
  composerQueue: view("composerQueue"),
  submitTopic: scalar("submitTopic"),
  approvalMode: view("approvalMode"),
  canResumeGeneration: scalar("canResumeGeneration"),
  resumeUnavailableReason: scalar("resumeUnavailableReason"),
  activeSkills: scalar("activeSkills"),
  activeSubAgents: scalar("activeSubAgents"),
  todos: stream("todos"),
  activeTodoObligationEpochId: notShown(
    "runtime-internal obligation epoch; neither client shows it"
  ),
  isPaused: notShown("legacy flag; neither client reads it (index pause is `folderIndexProgress`)"),
  sessionId: view("focusedSessionId"),
  incognito: view("incognito"),
  streamingText: stream("streamingText"),
  streamingReasoning: stream("streamingReasoning"),
  liveTurnPresentation: stream("liveTurn"),
  toolCallRecords: notShown("Mac-only: app-management permission notes tool calls"),
  harnessObservability: scalar("harnessObservability"),
  harnessInlineNotice: scalar("harnessInlineNotice"),
  promptProgress: scalar("promptProgress"),
  tokensPerSecond: notShown(
    "the status line omits tokens per second on the Mac too (telemetry only)"
  ),
  cacheHitRatio: scalar("cacheHitRatio"),
  completionTokens: scalar("completionTokens"),
  taskBudget: scalar("taskBudget"),
  usageLedger: scalar("usageLedger"),
  isLoading: notShown("neither client reads it; the run state is `generating`"),
  currentView: notShown("legacy; neither client reads it"),
  contextTokens: scalar("contextTokens"),
  maxContextTokens: scalar("maxContextTokens"),
  contextWindowSource: scalar("contextWindowSource"),
  contextUsageLevel: scalar("contextUsageLevel"),
  contextBreakdown: scalar("contextBreakdown"),
  activeTool: scalar("activeTool"),
  activeToolCallId: notShown("Mac keeps it only to reset optimistic state; no view reads it"),
  skillsVersion: scalar("skillsVersion"),
  availableModels: view("models"),
  workspaceSummary: {
    kind: "notShown",
    reason: "the explorer lists files from `workspaceFilesRevision`, not the summary",
    storedIn: "workspaceSummary"
  },
  workspaceRoot: stream("workspaceRoot"),
  workspaceFilesRevision: stream("workspaceFilesRevision"),
  folderIndexProgress: scalar("folderIndexProgress"),
  designSystemImportProgress: scalar("designSystemImportProgress"),
  workingFolder: stream("workingFolder"),
  sessionChatMcpServers: stream("sessionChatMcpServers"),
  memoryEnabled: stream("memoryEnabled"),
  pendingPermission: view("pendingPermission"),
  pendingUserInput: view("pendingUserInput"),
  chatThinkingCapabilities: notShown(
    "the picker reads the localized getThinkingVariants IPC; the snapshot copy is not localized"
  ),
  toolDiagnostics: stream("toolDiagnostics"),
  sessionActivity: view("sessionActivity"),
  unseenCompletions: scalar("unseenCompletions"),
  gitStrip: scalar("gitStrip"),
  browserPane: scalar("browserPane"),
  conversationOutline: scalar("conversationOutline"),
  agentsStatus: scalar("agentsStatus"),
  backgroundTasks: notShown("companion-only; the Mac polls its own task list"),
  providerCatalogStatus: stream("providerCatalogStatus"),
  connectedProviders: stream("connectedProviders"),
  localEngine: {
    kind: "notShown",
    reason: "the Mac shows Mokun's own engine under Providers and in onboarding",
    gap: true,
    storedIn: "localEngine"
  },
  unavailableModels: stream("unavailableModels"),
  modelChoices: stream("modelChoices")
};

/** Patchable wire keys that carry deltas or appends; the reducer folds them into stream fields. */
export const PATCH_DELTA_KEYS: readonly string[] = [
  "messagesDelta",
  "liveTurnDelta",
  "streamingReasoningAppend",
  "streamingTextAppend"
];
