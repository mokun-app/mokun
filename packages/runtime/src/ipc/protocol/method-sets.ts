import { IPC_SESSION_SCOPED_METHOD_NAMES } from "../browser.js";
import type { IpcMethod } from "./method-map.js";

export const IPC_SESSION_METHODS = new Set<IpcMethod>([
  "listSessions",
  "createSession",
  "discardSessionWorktree",
  "moveSessionToProject",
  "switchSession",
  "openChatProject",
  "renameSession",
  "deleteSession",
  "setSessionArchived",
  "setSessionPinned",
  "deleteProject",
  "createChatProject",
  "updateChatProject",
  "getChatProject",
  "markChatProjectViewed",
  "reorderChatProjects",
  "createDesignSystemSetupProject",
  "listProjects",
  "listCodeProjects",
  "wakeCodeProject",
  "revokeOwnDevice",
  "rebuildChatProjectIndex",
  "attachChatProjectDocument",
  "removeChatProjectDocument",
  "attachChatProjectReadOnlyPath",
  "removeChatProjectReadOnlyPath",
  "setChatProjectWorkingFolder",
  "addChatProjectLibraryFile",
  "createDesignFolder",
  "updateDesignFolder",
  "deleteDesignFolder",
  "moveDesignToFolder",
  "attachDesignFolderReadOnlyPath",
  "handOffDesignToChatProject",
  "openInDesign",
  "openRepoInDesign",
  "peekSession",
  "loadSession",
  "fetchTurnDetails",
  "fetchMessageDetails",
  "fetchSubAgentChat",
  "fetchOlderMessages",
  "setChatWorkingFolder",
  "setFolderIndexPaused",
  "getFolderIndexPlan",
  "getFolderTranscriptionPlan",
  "setFolderTranscription",
  "patchSessionPins",
  "exportSession",
  "forkSession"
]);

export const IPC_SKILL_METHODS = new Set<IpcMethod>([
  "listSkills",
  "listComposerCommands",
  "installSkill",
  "getSkill",
  "listSkillFiles",
  "readSkillFile",
  "exportSkill",
  "deleteSkill",
  "setSkillEnabled",
  "searchSkillRegistry",
  "getRegistrySkill",
  "installFromRegistry",
  "previewClaudePlugin",
  "installClaudePlugin",
  "listMokunPlugins",
  "uninstallMokunPlugin"
]);

export const IPC_MCP_METHODS = new Set<IpcMethod>([
  "listMcpServers",
  "listMcpConnectorCatalog",
  "addMcpServer",
  "addMcpServerGlobal",
  "toggleMcpServer",
  "reconnectMcpServer",
  "setTaskMcpServers",
  "updateMcpServer",
  "removeMcpServer",
  "setMcpDisabledTools",
  "getMcpAppView",
  "callMcpAppTool",
  "getPendingMcpProjectServers",
  "trustMcpProjectServer",
  "blockMcpProjectServer",
  "previewMcpBundle",
  "installMcpBundle",
  "probeMcpServer"
]);

export const IPC_MEMORY_METHODS = new Set<IpcMethod>([
  "listMemories",
  "deleteMemory",
  "updateMemory",
  "createMemory",
  "exportMemories",
  "clearMemories",
  "getMemoryStats",
  "getProjectKnowledgeStatus",
  "clearProjectKnowledgeIndex",
  "getDocSyncStatus",
  "syncDocSync"
]);

export const IPC_SETTINGS_METHODS = new Set<IpcMethod>([
  "setModel",
  "setChatThinkingMode",
  "getThinkingVariants",
  "getSettings",
  "updateSettings",
  "patchSettings",
  "removeProvider",
  "resetSettings",
  "getOsSandboxStatus",
  "setupOsSandbox",
  "listChatToolCatalog",
  "getOfficeRenderingPack",
  "installOfficeRenderingPack",
  "removeOfficeRenderingPack",
  "getProjectHooks",
  "updateProjectHooks",
  "trustImportedHooks",
  "getPermissionRules",
  "addPermissionRule",
  "removePermissionRule",
  "listSkillHookTrust",
  "revokeSkillHookTrust",
  "addAllowedCommands",
  "allowMcpTools",
  "listStandingGrants",
  "revokeStandingGrants",
  "listProjectOverrides"
]);

export const IPC_PROVIDER_METHODS = new Set<IpcMethod>([
  "listProviders",
  "testConnection",
  "getModels",
  "revalidateProviderCatalogs",
  "discoverLocalServers",
  "getChatgptPlanStatus",
  "startChatgptPlanSignIn",
  "cancelChatgptPlanSignIn",
  "signOutChatgptPlan",
  "getSecretStoreStatus",
  "setLocalKeySecretConsent"
]);

export const IPC_BACKUP_METHODS = new Set<IpcMethod>([
  "exportMokunBackup",
  "importMokunBackup",
  "listRestoredFolderGrants",
  "confirmRestoredFolderGrants",
  "dropRestoredFolderGrants",
  "listSetupExportCandidates",
  "exportSetupBundle",
  "previewSetupBundle",
  "importSetupBundle"
]);

export const IPC_LSP_METHODS = new Set<IpcMethod>(["listLspServers", "installLspServer"]);

export const IPC_WORKSPACE_INSPECTOR_METHODS = new Set<IpcMethod>([
  "startInspectorShellTask",
  "readInspectorShellTask",
  "listInspectorShellTasks",
  "writeInspectorShellTask",
  "killInspectorShellTask",
  "resizeInspectorShellTask",
  "loadWorkspaceGitChanges",
  "discardWorkspaceGitFile",
  "discardWorkspaceGitHunk",
  "loadGitCommitFiles",
  "draftGitCommitMessage",
  "commitGitFiles",
  "writeWorkspaceFile",
  "listWorkspaceFiles",
  "readWorkspaceFile",
  "renderDocumentPreview",
  "readTablePreview",
  "fileChangePreview",
  "readMediaTranscript",
  "searchWorkspaceFiles",
  "searchWorkspaceText",
  "workspaceFileOperation",
  "workingFolderStatus"
]);

/** Workbench surfaces beside the chat: git strip, side-task chips, e-mail draft and place cards, browser pane. */
export const IPC_WORKBENCH_METHODS = new Set<IpcMethod>([
  "runGitStripAction",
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
  "browserPaneCompareBefore"
]);

export const IPC_GENERATION_METHODS = new Set<IpcMethod>([
  "sendMessage",
  "clearComposerQueue",
  "updateComposerQueue",
  "steerComposerQueue",
  "setApprovalMode",
  "resolvePlanApproval",
  "rewindTo",
  "revertCheckpointFile",
  "undoneCheckpointFiles",
  "regenerateResponse",
  "editUserMessage",
  "refreshWorkspaceSummary",
  "cancel",
  "resume",
  "clearMessages"
]);

export const IPC_ATTACHMENT_METHODS = new Set<IpcMethod>(["attach", "detach"]);

export const IPC_INTERACTION_METHODS = new Set<IpcMethod>([
  "resolvePermission",
  "resolveUserInput",
  "chooseInlineWidgetReply"
]);

/**
 * Methods that act on ONE conversation (its store, controller, checkpoints,
 * working folder, pins or staged attachments). Clients put the displayed
 * chat's id in the envelope `sessionId` for these (Parallel Sessions L12), so
 * a focus change racing the request can never route it into another chat.
 * Mirrored in `contracts/ipc-session-scoped-methods.json`, which every client
 * asserts against; the names live in the browser-safe entry (`browser.ts`) so
 * the Tauri webview imports them instead of keeping a copy.
 */
export const IPC_SESSION_SCOPED_METHODS = new Set<IpcMethod>(IPC_SESSION_SCOPED_METHOD_NAMES);

export const IPC_CANVAS_METHODS = new Set<IpcMethod>([
  "loadWhiteboard",
  "renderWhiteboardEditor",
  "saveWhiteboard",
  "exportWhiteboard"
]);

export const IPC_DESIGN_PROJECT_METHODS = new Set<IpcMethod>([
  "getDesignPack",
  "getDesignCatalogPreview",
  "getDesignProjectCover",
  "importDesignSystem",
  "prepareDesignSystemSetup",
  "fetchDesignSource",
  "removeDesignSystem",
  "renameDesignSystem",
  "getDesignSystemPreview",
  "duplicateChatProject",
  "addChatProjectBriefFile",
  "prepareDesignHandoff"
]);

/** The ⌘K palette: one search over chats, projects and artifacts (`agent/global-search.ts`). */
export const IPC_GLOBAL_SEARCH_METHODS = new Set<IpcMethod>(["searchEverything"]);

export const IPC_DESIGN_REQUEST_METHODS = new Set<IpcMethod>([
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
  "previewTakeOver",
  "takeOver",
  "addDesignSystemToLibrary"
]);

/** A design page's undo / redo (`processors/design-page-history.ts`). */
export const IPC_DESIGN_HISTORY_METHODS = new Set<IpcMethod>([
  "designPageHistory",
  "undoDesignPage",
  "redoDesignPage"
]);

export const IPC_CHAT_FILE_METHODS = new Set<IpcMethod>([
  "listChatFiles",
  "listProjectArtifacts",
  "listChatArtifactPreviews",
  "getDesignPageThumbnail",
  "getDesignDeckThumbnail",
  "getDesignBoard",
  "setDesignPageBoardHidden",
  "showHiddenDesignPages",
  "getDesignPageTokens",
  "getDesignDeckNotes",
  "listArtifactComments",
  "updateArtifactComments",
  "promoteChatArtifact",
  "removeChatLibraryEntry",
  "mergeChatLibraryCopies",
  "disconnectArtifactCopy"
]);

export const IPC_AGENT_METHODS = new Set<IpcMethod>([
  "listAgents",
  "saveAgent",
  "deleteAgent",
  "moveAgent",
  "runAgent",
  "listAgentRuns",
  "addAgentGrant",
  "trustAgentDefinition",
  "listAgentInbox",
  "setAgentPaused",
  "setAgentsPaused",
  "checkAgent",
  "getChatAgentSeed",
  "listAgentTemplates",
  "draftAgent",
  "describeAgentGrants",
  "editAgentGrants",
  "previewAgentTrigger",
  "listScheduledWorkspaces",
  "getAgentsStatus",
  "getModelServingSlots",
  "suggestAgentName"
]);

/** Read-aloud and talk mode (`processors/speech-processor.ts`); the talk calls are session-scoped. */
export const IPC_SPEECH_METHODS = new Set<IpcMethod>([
  "speechStatus",
  "speechAcceptTerms",
  "speechSetPreferences",
  "speechSynthesize",
  "speechCancel",
  "talkStart",
  "talkStop",
  "talkSubmit",
  "talkPlayback",
  "talkInterrupt"
]);

/** Importing from another assistant (`processors/import-processor.ts`). */
export const IPC_IMPORT_METHODS = new Set<IpcMethod>([
  "previewImport",
  "commitImport",
  "undoImport",
  "getImportStatus"
]);

/** Mokun's own engine and its models (`processors/local-model-processor.ts`). */
export const IPC_LOCAL_MODEL_METHODS = new Set<IpcMethod>([
  "getLocalLibrary",
  "suggestLocalModel",
  "searchLocalModels",
  "getModelMakers",
  "getLocalModelVersions",
  "downloadLocalModel",
  "resumeLocalDownload",
  "pauseLocalDownload",
  "cancelLocalDownload",
  "removeLocalModel",
  "getLocalModelSetup",
  "customizeLocalModel",
  "useLocalModelFolder",
  "getLocalEngineLog",
  "clearLocalEngineSaved",
  "signInToHub",
  "cancelHubSignIn",
  "signOutOfHub",
  "unloadLocalModel"
]);
