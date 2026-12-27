import type { IpcSettingsMethods } from "../protocol/settings.js";
import type { ParamShapes } from "./types.js";

export const SETTINGS_PARAM_SHAPES: ParamShapes<IpcSettingsMethods> = {
  listMemories: {
    "workspaceHash?": "string",
    "workspaceRoot?": "string",
    "search?": "string",
    "maxResults?": "number"
  },
  deleteMemory: { id: "id", "hard?": "boolean", "workspaceRoot?": "string" },
  updateMemory: {
    "workspaceRoot?": "string",
    "id?": "string",
    "topic?": "string",
    "content?": "string",
    "tags?": "array",
    "confidence?": "number"
  },
  createMemory: {
    "workspaceHash?": "string",
    "workspaceRoot?": "string",
    category: ["project-structure", "decision", "convention", "fact", "context", "preference"],
    topic: "string",
    content: "string",
    "tags?": "array"
  },
  exportMemories: { "workspaceHash?": "string", "workspaceRoot?": "string", "title?": "string" },
  clearMemories: { "workspaceHash?": "string", "workspaceRoot?": "string", "hard?": "boolean" },
  getMemoryStats: { "workspaceHash?": "string", "workspaceRoot?": "string" },
  getProjectKnowledgeStatus: { "workspaceRoot?": "string" },
  clearProjectKnowledgeIndex: { rebuild: "boolean" },
  getDocSyncStatus: null,
  syncDocSync: null,
  setModel: { model: "string", "provider?": "any" },
  setChatThinkingMode: { mode: "string" },
  getThinkingVariants: { "modelId?": "string", "provider?": "string" },
  getSettings: { "workspaceRoot?": "string", "scope?": ["global", "project"] },
  updateSettings: {
    settings: "any",
    "replaceAllowedCommands?": "boolean",
    "workspaceRoot?": "string",
    "scope?": ["global", "project"],
    "clearOverrides?": "array"
  },
  patchSettings: {
    patch: "object",
    "hostKeys?": "boolean",
    "replaceAllowedCommands?": "boolean",
    "workspaceRoot?": "string",
    "scope?": ["global", "project"],
    "clearOverrides?": "array"
  },
  removeProvider: { provider: "string" },
  resetSettings: null,
  getOsSandboxStatus: { "recheck?": "boolean" },
  setupOsSandbox: null,
  getProjectHooks: null,
  updateProjectHooks: { json: "string" },
  getPermissionRules: null,
  addPermissionRule: { layer: "id", decision: ["allow", "ask", "deny"], rule: "id" },
  removePermissionRule: { layer: "id", decision: ["allow", "ask", "deny"], rule: "id" },
  trustImportedHooks: { hooksHash: "string" },
  listSkillHookTrust: null,
  revokeSkillHookTrust: { skillId: "string" },
  addAllowedCommand: { prefix: "string" },
  addAllowedCommands: { prefixes: "array" },
  allowMcpTools: { toolNames: "array" },
  removeAllowedCommands: { prefixes: "array" },
  listAllowedCommands: null,
  listProviders: null,
  testConnection: { "provider?": "string" },
  getModels: { "provider?": "string" },
  revalidateProviderCatalogs: null,
  discoverLocalServers: null,
  getChatgptPlanStatus: null,
  startChatgptPlanSignIn: { "openBrowser?": "boolean" },
  cancelChatgptPlanSignIn: null,
  signOutChatgptPlan: null,
  getSecretStoreStatus: null,
  setLocalKeySecretConsent: { localKey: "boolean" },
  exportMokunBackup: {
    destinationPath: "string",
    "includeLogs?": "boolean",
    "includeTraces?": "boolean",
    "includeLsp?": "boolean",
    "password?": "string"
  },
  importMokunBackup: { archivePath: "string", "mode?": "string", "password?": "string" },
  listRestoredFolderGrants: null,
  confirmRestoredFolderGrants: { "ids?": "array" },
  dropRestoredFolderGrants: { "ids?": "array" },
  listSetupExportCandidates: null,
  exportSetupBundle: {
    "destinationPath?": "id",
    "name?": "string",
    selection: "object",
    "decisions?": "object"
  },
  previewSetupBundle: { archivePath: "id" },
  importSetupBundle: {
    archivePath: "id",
    expectedDigest: "id",
    "skip?": "array",
    "replace?": "array"
  }
};
