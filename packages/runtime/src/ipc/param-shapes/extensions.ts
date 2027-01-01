import type { IpcExtensionMethods } from "../protocol/extensions.js";
import type { ParamShapes } from "./types.js";

export const EXTENSIONS_PARAM_SHAPES: ParamShapes<IpcExtensionMethods> = {
  listSkills: { "workspaceRoot?": "string", "scope?": ["global", "project"] },
  listComposerCommands: { "pages?": "boolean" },
  installSkill: { path: "id", "scope?": ["global", "project"], "workspaceRoot?": "string" },
  getSkill: { id: "id", "workspaceRoot?": "string" },
  listSkillFiles: { id: "id", "workspaceRoot?": "string" },
  readSkillFile: { id: "id", relativePath: "id", "workspaceRoot?": "string" },
  exportSkill: { id: "id", "destinationPath?": "id", "workspaceRoot?": "string" },
  deleteSkill: { id: "id", "workspaceRoot?": "string" },
  setSkillEnabled: { id: "id", enabled: "boolean", workspaceRoot: "string", scope: ["project"] },
  searchSkillRegistry: { "query?": "string", "page?": "number" },
  getRegistrySkill: { namespace: "string", slug: "string" },
  installFromRegistry: {
    namespace: "id",
    slug: "id",
    "scope?": ["global", "project"],
    acknowledgedRisks: "boolean",
    "workspaceRoot?": "string"
  },
  previewClaudePlugin: { url: "id", "marketplace?": "string", "plugin?": "string" },
  installClaudePlugin: {
    url: "id",
    expectedDigest: "id",
    "marketplace?": "string",
    "plugin?": "string",
    "allowHooks?": "boolean"
  },
  listMokunPlugins: null,
  uninstallMokunPlugin: { name: "string" },
  setMokunPluginHooks: { name: "id", allowed: "boolean" },
  checkMokunPluginUpdates: { "refresh?": "boolean" },
  listClaudeMarketplaces: null,
  addClaudeMarketplace: { url: "id" },
  removeClaudeMarketplace: { name: "id" },
  listMcpServers: { "workspaceRoot?": "string", "scope?": ["global", "project"] },
  listMcpConnectorCatalog: { "workspaceRoot?": "string", "scope?": ["global", "project"] },
  addMcpServer: {
    json: "string",
    "waitForAttach?": "boolean",
    "workspaceRoot?": "string",
    "scope?": ["global", "project"]
  },
  addMcpServerGlobal: { json: "string", "waitForAttach?": "boolean" },
  toggleMcpServer: {
    name: "string",
    enabled: "boolean",
    "workspaceRoot?": "string",
    "scope?": ["global", "project"]
  },
  reconnectMcpServer: { name: "string", "workspaceRoot?": "string" },
  setTaskMcpServers: { "servers?": "array" },
  updateMcpServer: {
    name: "string",
    json: "string",
    "scope?": "string",
    "workspaceRoot?": "string"
  },
  removeMcpServer: { name: "string", "workspaceRoot?": "string" },
  setMcpDisabledTools: { name: "string", disabledTools: "array", "workspaceRoot?": "string" },
  getMcpAppView: { toolCallId: "id", "theme?": ["light", "dark"] },
  callMcpAppTool: { toolCallId: "id", name: "id", "arguments?": "object" },
  getPendingMcpProjectServers: { "workspaceRoot?": "string" },
  trustMcpProjectServer: { name: "id", launchDigest: "id", "workspaceRoot?": "string" },
  blockMcpProjectServer: { name: "string", "workspaceRoot?": "string" },
  previewMcpBundle: { archivePath: "id" },
  installMcpBundle: {
    archivePath: "id",
    expectedDigest: "id",
    "userConfig?": "object",
    "waitForAttach?": "boolean",
    "workspaceRoot?": "string",
    "scope?": ["global", "project"]
  },
  probeMcpServer: { "url?": "string", "json?": "string", "transport?": "string" },
  listLspServers: null,
  installLspServer: { id: "string" }
};
