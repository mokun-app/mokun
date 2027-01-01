// ---------------------------------------------------------------------------
// Agent runtime: events, orchestrator, permissions, hooks, sub-agents, sessions between agents
// ---------------------------------------------------------------------------
export {
  AgentEventEmitter,
  StreamAccumulator,
  ToolRegistry,
  composeMiddlewares
} from "./agent/index.js";
export type {
  AgentEvent,
  AgentEventHandler,
  AgentStatus,
  AgentEventType,
  AnyAgentEvent,
  ChildAddedAgentEvent,
  ContentAgentEvent,
  EventSubscription,
  OrchestratorId,
  RegisteredTool,
  StatusAgentEvent,
  StreamTelemetryAgentEvent,
  ToolCallAgentEvent,
  ToolResultAgentEvent,
  TurnDiscardedAgentEvent,
  TurnStartedAgentEvent,
  TurnEndedAgentEvent,
  ToolMiddleware,
  ToolRunner
} from "./agent/index.js";
export type { StreamingTelemetryCallbacks } from "./provider/openai-compatible-gateway.js";
export { createPermissionMiddleware } from "./agent/permission/permission-middleware.js";
export {
  isSiteGrantRule,
  listAppGrants,
  listProjectGrants,
  revokeStoredGrants
} from "./agent/permission/standing-grants.js";
export { type PermissionController } from "./agent/permission/permission-ask-types.js";
export {
  createSessionShellGrants,
  type SessionShellGrants,
  type SessionShellGrantsState
} from "./permissions/session-shell-grants.js";
export {
  loadProjectSandboxGrants,
  saveProjectSandboxGrants
} from "./permissions/project-sandbox-grants.js";
export {
  normalizePermissionResolution,
  formatPermissionRejection,
  type PermissionResolution,
  type PermissionRejectCode
} from "./permissions/permission-resolution.js";
export { browserApprovalPageOf } from "./agent/presentation/formatters/tool-labels-browser-approval.js";
export { buildNonCommandPermissionReason } from "./agent/permission/permission-ask-subject.js";
export {
  AUTO_APPROVE_SHELL_CONTROL_TOOLS,
  resolvePermissionAskPreflight,
  type PermissionAskPreflight,
  type PermissionAskPreflightInput,
  type PermissionAskHostContext,
  type PermissionAskPrompt
} from "./agent/permission/permission-ask-policy.js";
export {
  enqueuePermissionAsk,
  completePermissionAsk,
  cancelAllPermissionAsks,
  pendingPermissionQueueDepth,
  type PermissionAskEnqueueSlot,
  type ParkedPermissionAsk
} from "./agent/permission/permission-ask-queue.js";
export {
  parkUserInputAsk,
  completeUserInputAsk,
  cancelAllUserInputAsks,
  pendingUserInputQueueDepth,
  type ParkedUserInput,
  type UserInputAskRequest
} from "./agent/user-input-ask-queue.js";
export { describeProjectExtras, NO_PROJECT_EXTRAS } from "./agent/project-extras.js";
export {
  DEFAULT_PROJECT_HOOKS_JSON,
  ProjectHookRunner,
  describeProjectHooks,
  getProjectHooksPath,
  loadProjectHooks,
  saveTrustedProjectHooksJson,
  switchProjectHook,
  trustHookSource,
  type MokunHookEvent,
  type MokunProjectHooksConfig,
  type ProjectHooksPayload
} from "./agent/hooks/project-hooks.js";
export {
  type ProjectHooksTrustState,
  type ProjectHooksTrustStatus
} from "./hooks/project-hooks-trust.js";
export {
  listSkillHookApprovals,
  revokeSkillHookApproval,
  type SkillHookApproval
} from "./skills/skill-hook-consent.js";
export {
  activityStatusOf,
  chatStatus,
  projectSessionActivity,
  sessionActivityKey,
  sessionActivityOf,
  type ActivityStatus,
  type ChatStatus,
  type SessionActivity
} from "./agent/session/session-activity.js";
export { normalizeComposerQueueItem } from "./agent/composer-queue.js";
export {
  MAX_SESSION_MESSAGE_HOPS,
  renderSessionMessage,
  sendSessionMessage,
  sessionMessageHop,
  type SessionMessageEndpoint,
  type SessionMessagingHost,
  type SessionWrites
} from "./agent/session/session-messages.js";
export { PullRequestCareService } from "./agent/pull-request-care/pull-request-care-service.js";
export { listSessionPeers, type SessionPeer } from "./agent/session/session-message-peers.js";
export { sessionMessaging } from "./agent/session/session-messaging-port.js";
export { projectChatHistory } from "./sessions/project-chat-history.js";
export { userAuthoredText, wrapOutsideContent } from "./agent/provenance/user-authored-text.js";
export {
  AgentOrchestrator,
  type OrchestratorStatus,
  type AgentOrchestratorConfig
} from "./agent/orchestrator/orchestrator.js";
export { createSubAgentToolDescriptors } from "./agent/spawn-sub-agent-tool.js";
export { keptWorktreeFolders } from "./agent/sub-agent/sub-agent-worktree-owner.js";
export type {
  SubAgentModelChoice,
  SubAgentModelServing
} from "./agent/sub-agent/sub-agent-model-pick.js";
export { createRecentCommandsStore } from "./agent/recent-commands.js";
export { loadCommandFiles, type CommandFile } from "./agent/command-files.js";
export {
  loadAgentCatalog,
  loadSubAgentDefinitions,
  isValidAgentName,
  isWritableAgentSource,
  readAgentDefinition,
  type AgentCatalog,
  type AgentCatalogEntry,
  type AgentDefinitionDiagnostic,
  type SubAgentDefinition,
  type SubAgentDefinitionPaths,
  type SubAgentDefinitionSource
} from "./agent/sub-agent/agent-definitions.js";
export {
  AgentDefinitionWriteError,
  deleteAgentDefinition,
  findAgentDefinitionFile,
  inlineAgentEntry,
  moveAgentDefinition,
  saveAgentDefinition,
  type AgentDefinitionInput,
  type AgentWritePaths
} from "./agent/sub-agent/agent-definition-writer.js";
export type {
  AgentModelRef,
  AgentNotify,
  AgentTrigger,
  FolderTrigger,
  PullRequestTrigger,
  ScheduleTrigger
} from "./agent/sub-agent/agent-definition-fields.js";
export {
  createSubAgent,
  createSubAgentSession,
  runSubAgentSession,
  getStaticSubAgentPrompt,
  getDynamicSubAgentContext,
  type SubAgentConfig,
  type SubAgentState,
  type SubAgentType,
  type ModelSelectionResult,
  type ToolDescriptor,
  type SubAgentEventHandler
} from "./agent/sub-agent.js";
export type { ForkServing } from "./agent/warm-side-call-run.js";
export { runSessionTitleFork, sessionTitlePending } from "./agent/session/session-title-fork.js";
export {
  pendingRequestTitles,
  runRequestTitleFork
} from "./agent/session/session-request-titles.js";
export { IdlePromptForkGate } from "./agent/orchestrator/idle-prompt-fork.js";
export { endpointBusyInOtherProcess } from "./models/kv-slot-endpoint-presence.js";
