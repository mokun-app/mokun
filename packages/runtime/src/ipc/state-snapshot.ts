import { randomUUID } from "node:crypto";
import { answeredUserInputStep } from "../agent/user-input-ask-queue.js";
import { DEFAULT_APPROVAL_MODE } from "../permissions/approval-mode.js";
import type { ComposerQueueState, AgentState } from "../contracts/agent-state.js";
import { projectTodosForWire } from "../agent/presentation/todo-obligation-scope.js";
import { resolveGenerationResumePolicy } from "../agent/generation-resume-policy.js";
import {
  appThinkingModeForModel,
  resolveEffectiveThinkingLevel
} from "../agent/thinking-mode-config.js";
import { resolveChatThinkingCapabilities } from "../models/chat-thinking-capabilities.js";
import { contextWindowScalars, generationOutcomeScalars } from "./state-snapshot-scalars.js";
import { scaleContextBreakdown } from "../agent/context-breakdown.js";
import { catalogSnapshotFields } from "./catalog-snapshot-fields.js";
import { browserPaneClientState } from "./browser-pane-client-state.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";
import { applyTranscriptViewport } from "./transcript-viewport.js";
import type { SnapshotWireCaches } from "./state-snapshot-cache.js";
import { projectSessionActivity, type SessionActivity } from "../agent/session/session-activity.js";
import { capCumulativeStreamWire } from "../agent/live-reasoning-rail.js";
import { resolveCompanionMood } from "../agent/presentation/companion-mood.js";
import { WIRE_VIEWPORT_BYTE_BUDGET } from "./turn-fidelity-plane.js";
import { deriveConversationOutline } from "../agent/presentation/conversation-outline.js";
import { BASE_DISPLAY_LOCALE } from "../utils/display-locale.js";
import {
  permissionCardPhrases,
  renderPermissionCard
} from "../agent/presentation/permission-card.js";
import { permissionAskFlags } from "../agent/permission/permission-ask-flags.js";
import {
  messageActionsById,
  runtimeSurface,
  withMessageActions,
  type MessageActionKind
} from "../agent/presentation/message-actions.js";
import { rewindUndoRow } from "./processors/checkpoint-rewind-undo.js";
import type { StateSnapshot } from "./state-snapshot-types.js";

/** Stable empty queue so an idle store does not look changed to the patch differ. */
const EMPTY_COMPOSER_QUEUE: ComposerQueueState[] = [];

/**
 * Identifies this runtime process. A reconnecting client compares it against the
 * previous snapshot's id to tell a genuine runtime restart (fresh process, thin
 * post-restart snapshot) from a deliberate state change.
 */
const RUNTIME_INSTANCE_ID = randomUUID();

const actionsCache = new WeakMap<
  object,
  { key: string; actions: Map<string, MessageActionKind[]> }
>();

/** The actions of the whole transcript, held while the store keeps its messages array. */
function transcriptActions(
  deps: Pick<IpcServerDeps, "resolveChatProjectRoots" | "store">,
  state: AgentState
): Map<string, MessageActionKind[]> {
  const surface = runtimeSurface(deps);
  const incognito = state.incognito === true;
  const undoRow = rewindUndoRow(deps.store);
  const key = `${surface}:${incognito}:${undoRow ?? ""}`;
  const held = actionsCache.get(state.messages);
  if (held && held.key === key) return held.actions;
  const actions = messageActionsById(state.messages, {
    surface,
    incognito,
    rewindUndoRow: undoRow
  });
  actionsCache.set(state.messages, { key, actions });
  return actions;
}

function effectiveThinkingLevel(
  deps: Pick<IpcServerDeps, "getReasoningCapability" | "getSettings" | "isDesignChat">,
  state: AgentState
): string {
  const provider = state.activeProvider || deps.getSettings?.().provider;
  const discovered = deps.getReasoningCapability?.(state.activeModel);
  const model = { modelId: state.activeModel, provider };
  return resolveEffectiveThinkingLevel(
    state,
    appThinkingModeForModel(
      deps.getSettings?.() ?? {},
      model,
      deps.isDesignChat?.() ? "design" : "chat"
    ),
    {
      modelId: state.activeModel,
      ...(provider ? { provider } : {}),
      ...(discovered ? { discovered } : {})
    }
  );
}

/** What a state snapshot reads from the server. */
export type StateSnapshotDeps = Pick<
  IpcServerDeps,
  | "agentController"
  | "agents"
  | "externalSessionActivity"
  | "getAvailableModels"
  | "getBrowserPane"
  | "getConnectedProviders"
  | "getDesignSystemImportProgress"
  | "getFolderIndexProgress"
  | "getGitStrip"
  | "getModelChoices"
  | "getProviderCatalogStatus"
  | "getReasoningCapability"
  | "getSessionChatPins"
  | "getSettings"
  | "getUnavailableModels"
  | "getWorkingCopyRoot"
  | "getWorkingFolder"
  | "getWorkspaceFilesRevision"
  | "isDesignChat"
  | "getWorkspaceSummary"
  | "liveSessionStores"
  | "localLibrary"
  | "memoryService"
  | "resolveChatProjectRoots"
  | "store"
  | "turnFidelity"
  | "unseenCompletions"
  | "workspaceRoot"
>;

/** Every live chat's activity row; the snapshot and the light `/api/activity` read share it. */
export function liveSessionActivity(
  deps: Pick<IpcServerDeps, "externalSessionActivity" | "liveSessionStores" | "store">
): Record<string, SessionActivity> {
  return {
    ...deps.externalSessionActivity?.(),
    ...projectSessionActivity(deps.liveSessionStores?.() ?? [deps.store])
  };
}

/** The transcript page and the model picked for it. */
function conversationFields(deps: StateSnapshotDeps, wire: SnapshotWireCaches, state: AgentState) {
  const { identity: snapshotIdentity } = wire;
  const projectedMessages = deps.turnFidelity
    ? deps.turnFidelity.projectMessagesLight(state.messages)
    : wire.storeOnly.messages.project(state.messages);
  const viewport = applyTranscriptViewport(projectedMessages, undefined, WIRE_VIEWPORT_BYTE_BUDGET);
  const messages = withMessageActions(viewport.messages, transcriptActions(deps, state));
  return {
    runtimeInstanceId: RUNTIME_INSTANCE_ID,
    uiLocale: BASE_DISPLAY_LOCALE,
    messages,
    transcriptOlderAvailable: viewport.olderAvailable,
    attachments: snapshotIdentity.stable("attachments", state.attachments),
    activeModel: state.activeModel,
    activeProvider: state.activeProvider || deps.getSettings?.().provider || "",
    chatThinkingMode: state.chatThinkingMode ?? null,
    chatThinkingEffective: effectiveThinkingLevel(deps, state),
    providerHealth: state.providerHealth,
    mcpConnected: state.mcpConnected,
    mcpTotal: state.mcpTotal
  } satisfies Partial<StateSnapshot>;
}

/** The current run: progress, queue, todos and the live turn. */
function runFields(
  deps: StateSnapshotDeps,
  wire: SnapshotWireCaches,
  state: AgentState,
  resumePolicy: ReturnType<typeof resolveGenerationResumePolicy>
) {
  const { identity: snapshotIdentity } = wire;
  return {
    generating: state.generating,
    ...generationOutcomeScalars(state, deps.localLibrary?.status()),
    companionMood: resolveCompanionMood(state),
    composerQueue: wire.storeOnly.composerQueue.project(
      state.composerQueue ?? EMPTY_COMPOSER_QUEUE
    ),
    submitTopic: state.submitTopic ?? null,
    talk: state.talk ?? null,
    approvalMode: state.approvalMode ?? DEFAULT_APPROVAL_MODE,
    canResumeGeneration: resumePolicy.canResume,
    resumeUnavailableReason: resumePolicy.unavailableReason,
    activeSkills: snapshotIdentity.stable("activeSkills", state.activeSkills),
    activeSubAgents: state.activeSubAgents,
    todos: snapshotIdentity.stable(
      "todos",
      projectTodosForWire(state.todos, state.activeTodoObligationEpochId)
    ),
    activeTodoObligationEpochId: state.activeTodoObligationEpochId,
    isPaused: state.isPaused,
    sessionId: state.sessionId,
    incognito: state.incognito === true,
    streamingText: capCumulativeStreamWire(state.streamingText),
    streamingReasoning: capCumulativeStreamWire(state.streamingReasoning),
    liveTurnPresentation: deps.turnFidelity
      ? deps.turnFidelity.projectLiveTurnLight(state.liveTurnPresentation)
      : state.liveTurnPresentation,
    toolCallRecords: wire.toolCallRecords.project(state.toolCallRecords),
    harnessObservability: state.harnessObservability,
    harnessInlineNotice: state.harnessInlineNotice
  } satisfies Partial<StateSnapshot>;
}

/** Usage, context window, active tool and the model catalog. */
function meterFields(deps: StateSnapshotDeps, wire: SnapshotWireCaches, state: AgentState) {
  const { identity: snapshotIdentity } = wire;
  return {
    promptProgress: state.promptProgress,
    tokensPerSecond: state.tokensPerSecond,
    cacheHitRatio: state.cacheHitRatio,
    completionTokens: state.completionTokens,
    taskBudget: state.taskBudget,
    usageLedger: snapshotIdentity.stable("usageLedger", state.usageLedger),
    contextBreakdown: snapshotIdentity.stable(
      "contextBreakdown",
      scaleContextBreakdown(state.contextBreakdown, state.contextTokens) ?? null
    ),
    isLoading: state.isLoading,
    currentView: state.currentView,
    ...contextWindowScalars(state),
    activeTool: state.activeTool,
    activeToolCallId: state.activeToolCallId,
    skillsVersion: state.skillsVersion,
    availableModels: snapshotIdentity.stable("availableModels", deps.getAvailableModels()),
    ...catalogSnapshotFields(deps, snapshotIdentity)
  } satisfies Partial<StateSnapshot>;
}

/** The workspace and the panels beside the chat. */
function surfaceFields(deps: StateSnapshotDeps, wire: SnapshotWireCaches, state: AgentState) {
  const { identity: snapshotIdentity } = wire;
  return {
    workspaceSummary: deps.getWorkspaceSummary(),
    workspaceRoot: deps.workspaceRoot,
    workingCopyRoot: deps.getWorkingCopyRoot?.() ?? null,
    workspaceFilesRevision: deps.getWorkspaceFilesRevision?.() ?? 0,
    folderIndexProgress: deps.getFolderIndexProgress?.() ?? null,
    designSystemImportProgress: deps.getDesignSystemImportProgress?.() ?? null,
    workingFolder: deps.getWorkingFolder?.() ?? null,
    sessionChatMcpServers: snapshotIdentity.stable(
      "sessionChatMcpServers",
      deps.getSessionChatPins?.().chatMcpServers ?? []
    ),
    memoryEnabled: !!deps.memoryService,
    toolDiagnostics: snapshotIdentity.stable(
      "toolDiagnostics",
      deps.agentController.getToolDiagnostics()
    ),
    sessionActivity: snapshotIdentity.stable("sessionActivity", liveSessionActivity(deps)),
    unseenCompletions: snapshotIdentity.stable(
      "unseenCompletions",
      deps.unseenCompletions?.() ?? []
    ),
    gitStrip: snapshotIdentity.stable("gitStrip", deps.getGitStrip?.() ?? null),
    browserPane: snapshotIdentity.stable(
      "browserPane",
      browserPaneClientState(deps, deps.getBrowserPane?.())
    ),
    conversationOutline: snapshotIdentity.stable(
      "conversationOutline",
      deriveConversationOutline(state.messages)
    ),
    agentsStatus: snapshotIdentity.stable("agentsStatus", deps.agents?.getAgentsStatus() ?? null),
    chatThinkingCapabilities: snapshotIdentity.stable(
      "chatThinkingCapabilities",
      resolveChatThinkingCapabilities(
        state.activeModel,
        deps.getReasoningCapability?.(state.activeModel),
        state.activeProvider || deps.getSettings?.().provider
      )
    )
  } satisfies Partial<StateSnapshot>;
}

function pendingUserInputWire(
  pending: AgentState["pendingUserInput"]
): StateSnapshot["pendingUserInput"] {
  if (!pending) return undefined;
  return {
    id: pending.id,
    ...(pending.kind ? { kind: pending.kind } : {}),
    question: pending.question,
    ...(pending.reason ? { reason: pending.reason } : {}),
    options: pending.options,
    allowFreeform: pending.allowFreeform,
    ...(pending.multiSelect ? { multiSelect: true } : {}),
    ...(pending.placeholder ? { placeholder: pending.placeholder } : {}),
    ...(pending.tree ? { tree: pending.tree } : {}),
    ...(pending.allowFiles !== undefined ? { allowFiles: pending.allowFiles } : {}),
    ...(pending.allowDirectories !== undefined
      ? { allowDirectories: pending.allowDirectories }
      : {}),
    ...(pending.formFields ? { formFields: pending.formFields } : {}),
    stepIndex: pending.stepIndex,
    stepCount: pending.steps.length,
    ...answeredWire(pending)
  };
}

/** The dialogs the run is waiting on. */
function askFields(wire: SnapshotWireCaches, state: AgentState) {
  const { identity: snapshotIdentity } = wire;
  return {
    pendingPermission: snapshotIdentity.stable(
      "pendingPermission",
      pendingPermissionWire(state.pendingPermission)
    ),
    pendingUserInput: snapshotIdentity.stable(
      "pendingUserInput",
      pendingUserInputWire(state.pendingUserInput)
    )
  } satisfies Partial<StateSnapshot>;
}

export function createStateSnapshot(
  deps: StateSnapshotDeps,
  wire: SnapshotWireCaches
): StateSnapshot {
  const state = deps.store.getState();
  const resumePolicy = resolveGenerationResumePolicy(state);
  return {
    ...conversationFields(deps, wire, state),
    ...runFields(deps, wire, state, resumePolicy),
    ...meterFields(deps, wire, state),
    ...surfaceFields(deps, wire, state),
    ...askFields(wire, state)
  };
}

/** The visible step's earlier answer, without its step id (the wire names only the visible step). */
function answeredWire(pending: NonNullable<AgentState["pendingUserInput"]>): {
  answered?: NonNullable<NonNullable<StateSnapshot["pendingUserInput"]>["answered"]>;
} {
  const entry = answeredUserInputStep(pending);
  if (!entry) return {};
  const { stepId: _stepId, ...answered } = entry;
  return { answered };
}

function pendingPermissionWire(
  pending: AgentState["pendingPermission"]
): StateSnapshot["pendingPermission"] {
  if (!pending) return undefined;
  return {
    toolCallId: pending.toolCallId,
    toolName: pending.toolName,
    reason: pending.reason,
    ...(pending.command ? { command: pending.command } : {}),
    ...(pending.commandSegments ? { commandSegments: pending.commandSegments } : {}),
    ...(pending.suggestedPrefixes ? { suggestedPrefixes: pending.suggestedPrefixes } : {}),
    // The safety verdict has to reach the dialog, or the warning exists
    // only in the runtime and the user sees the same prompt as always.
    ...(pending.safetyWarning ? { safetyWarning: pending.safetyWarning } : {}),
    ...(pending.rememberPathPrefix ? { rememberPathPrefix: pending.rememberPathPrefix } : {}),
    ...(pending.requestedBy ? { requestedBy: pending.requestedBy } : {}),
    ...(pending.safetyLevel ? { safetyLevel: pending.safetyLevel } : {}),
    ...(pending.purpose ? { purpose: pending.purpose } : {}),
    ...(pending.rememberRule ? { rememberRule: pending.rememberRule } : {}),
    ...(pending.batch ? { toolCallIds: pending.batch.toolCallIds } : {}),
    ...(pending.dryRun ? { dryRun: pending.dryRun.hint ? { hint: pending.dryRun.hint } : {} } : {}),
    presentation: {
      ...renderPermissionCard(permissionCardPhrases(pending)),
      ...(pending.diff ? { diff: pending.diff } : {}),
      ...permissionAskFlags(pending)
    }
  };
}
