import type { PendingMcpServerWire } from "../../mcp/project-trust.js";
import type { IpcSwitchScope, IpcSwitchesWire } from "../switch-wire.js";

export interface IpcExtensionMethods {
  // Skills
  // The skill methods take `workspaceRoot`: a chat project's folder (else the focused chat's project).
  listSkills: {
    params: { workspaceRoot?: string; scope?: IpcSwitchScope } | undefined;
    result: { skills: unknown[]; switches?: IpcSwitchesWire };
  };
  listComposerCommands: { params: undefined; result: { commands: unknown[] } };
  installSkill: {
    params: { path: string; scope?: "global" | "project"; workspaceRoot?: string };
    result: unknown;
  };
  getSkill: { params: { id?: string; workspaceRoot?: string }; result: { skill: unknown } };
  listSkillFiles: { params: { id?: string; workspaceRoot?: string }; result: { files: unknown[] } };
  readSkillFile: {
    params: { id?: string; relativePath?: string; workspaceRoot?: string };
    result: unknown;
  };
  exportSkill: {
    params: { id?: string; destinationPath?: string; workspaceRoot?: string };
    result: unknown;
  };
  deleteSkill: { params: { id?: string; workspaceRoot?: string }; result: unknown };
  searchSkillRegistry: {
    params: { query?: string; page?: number };
    result: unknown;
  };
  getRegistrySkill: {
    params: { namespace: string; slug: string };
    result: { skill: unknown };
  };
  installFromRegistry: {
    params: {
      namespace: string;
      slug: string;
      scope?: "global" | "project";
      acknowledgedRisks: boolean;
      workspaceRoot?: string;
    };
    result: unknown;
  };
  /** Claude Code plugin from a GitHub URL (`skills/registry/claude-plugin-installer.ts`). */
  previewClaudePlugin: { params: { url: string }; result: unknown };
  installClaudePlugin: { params: { url: string; expectedDigest: string }; result: unknown };
  listMokunPlugins: { params: undefined; result: { plugins: unknown[] } };
  uninstallMokunPlugin: { params: { name: string }; result: { success: boolean; error?: string } };
  // MCP
  listMcpServers: {
    params: { workspaceRoot?: string; scope?: IpcSwitchScope } | undefined;
    result: { servers: unknown[]; switches?: IpcSwitchesWire };
  };
  listMcpConnectorCatalog: {
    params: undefined;
    result: { connectors: unknown[] };
  };
  addMcpServer: {
    params: {
      json: string;
      waitForAttach?: boolean;
      workspaceRoot?: string;
      scope?: IpcSwitchScope;
    };
    result: { success: boolean };
  };
  addMcpServerGlobal: {
    params: { json: string; waitForAttach?: boolean };
    result: { success: boolean };
  };
  toggleMcpServer: {
    params: { name: string; enabled: boolean; workspaceRoot?: string };
    result: { success: boolean };
  };
  reconnectMcpServer: {
    params: { name: string; workspaceRoot?: string };
    result: { success: boolean; error?: string };
  };
  setTaskMcpServers: {
    params: { servers?: string[] };
    result: { success: boolean; toolDiagnostics: unknown };
  };
  updateMcpServer: {
    params: { name: string; json: string; scope?: "global" | "project"; workspaceRoot?: string };
    result: { success: boolean };
  };
  removeMcpServer: {
    params: { name: string; workspaceRoot?: string };
    result: { success: boolean };
  };
  setMcpDisabledTools: {
    params: { name: string; disabledTools: string[]; workspaceRoot?: string };
    result: { success: boolean };
  };
  /**
   * MCP Apps (`mcp/mcp-app-view.ts`): the host page for a completed tool step
   * that carries `presentation.mcpApp`. Session-scoped — the step is read from
   * that chat's store; the tool is not re-run.
   */
  getMcpAppView: {
    params: { toolCallId: string; theme?: "light" | "dark" };
    result:
      | { success: true; html: string; prefersBorder: boolean; serverId: string; toolName: string }
      | { success: false; code: string; error: string };
  };
  /** A view's `tools/call`: only read-only, app-visible tools of the view's own server. */
  callMcpAppTool: {
    params: { toolCallId: string; name: string; arguments?: Record<string, unknown> };
    result:
      | { success: true; result: import("../../mcp/mcp-app-meta.js").McpAppToolResult }
      | { success: false; code: string; error: string };
  };
  getPendingMcpProjectServers: {
    params: { workspaceRoot?: string } | undefined;
    result: { pending: PendingMcpServerWire[] };
  };
  trustMcpProjectServer: {
    params: { name: string; launchDigest: string; workspaceRoot?: string };
    result: { success: boolean };
  };
  blockMcpProjectServer: {
    params: { name: string; workspaceRoot?: string };
    result: { success: boolean };
  };
  /**
   * Side-effect-free "Test connection" (`mcp/mcp-preflight.ts`): `url` or the
   * pasted server `json` (first remote server in it). Result: `McpProbeReport`.
   */
  /** Read a `.mcpb` bundle on this machine: manifest summary, questions, archive digest (`McpbPreview`). */
  previewMcpBundle: { params: { archivePath: string }; result: unknown };
  /** Install the previewed bundle (digest pinned) and add its server like a pasted one. */
  installMcpBundle: {
    params: {
      archivePath: string;
      expectedDigest: string;
      userConfig?: Record<string, unknown>;
      waitForAttach?: boolean;
      workspaceRoot?: string;
      scope?: IpcSwitchScope;
    };
    result: { success: boolean; name: string };
  };
  probeMcpServer: {
    params: { url?: string; json?: string; transport?: "streamable-http" | "sse" };
    result: unknown;
  };
  // Language servers (LSP)
  listLspServers: { params: undefined; result: { servers: unknown[] } };
  installLspServer: {
    params: { id: string };
    result: { success: boolean; serverId: string; message: string };
  };
}
