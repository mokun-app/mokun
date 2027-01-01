import type { PendingMcpServerWire } from "../../mcp/project-trust.js";
import type { IpcSwitchScope, IpcSwitchesWire } from "../../contracts/switch-wire.js";

export interface IpcExtensionMethods {
  // Skills
  // The skill methods take `workspaceRoot`: a chat project's folder (else the focused chat's project).
  // A skill row carries `scope` ("global" | "project": who owns it) and, unless `scope: "global"` was asked,
  // `projectEnabled` (false iff the addressed project switched it off).
  listSkills: {
    params: { workspaceRoot?: string; scope?: IpcSwitchScope } | undefined;
    result: { skills: unknown[]; switches?: IpcSwitchesWire };
  };
  /** `pages`: this client can open a command's page; without it those commands are left out. */
  listComposerCommands: {
    params: { pages?: boolean } | undefined;
    result: { commands: unknown[] };
  };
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
  /**
   * Switch one skill off (`enabled: false`) or on again for ONE project: the
   * skill stays installed and listed (`projectEnabled: false`), the project's
   * models and slash commands no longer offer it. Only `scope: "project"`
   * exists; the project is `workspaceRoot`.
   */
  setSkillEnabled: {
    params: { id: string; enabled: boolean; workspaceRoot: string; scope: "project" };
    result: { success: boolean };
  };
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
  /**
   * Claude Code plugin from a GitHub URL or a marketplace entry (`skills/registry/claude-plugin-installer.ts`).
   * The preview answers with `preview`, or with `choice` when the address holds several plugins.
   */
  previewClaudePlugin: {
    params: { url: string; marketplace?: string; plugin?: string };
    result: unknown;
  };
  installClaudePlugin: {
    params: {
      url: string;
      expectedDigest: string;
      marketplace?: string;
      plugin?: string;
      /** The user allowed the previewed hooks, in every project. */
      allowHooks?: boolean;
    };
    result: unknown;
  };
  /** `claudeCode`: plugins Claude Code installed; they load here and are managed there. */
  listMokunPlugins: { params: undefined; result: { plugins: unknown[]; claudeCode: unknown[] } };
  setMokunPluginHooks: {
    params: { name: string; allowed: boolean };
    result: { success: boolean; error?: string };
  };
  /** Newer versions of installed plugins; `refresh` asks GitHub again. Nothing is installed. */
  checkMokunPluginUpdates: { params: { refresh?: boolean }; result: unknown };
  /** Marketplaces of Claude Code and those added here (`skills/registry/claude-marketplaces.ts`). */
  listClaudeMarketplaces: { params: undefined; result: unknown };
  addClaudeMarketplace: { params: { url: string }; result: unknown };
  removeClaudeMarketplace: {
    params: { name: string };
    result: { success: boolean; error?: string };
  };
  uninstallMokunPlugin: { params: { name: string }; result: { success: boolean; error?: string } };
  // MCP
  // A server row carries `scope` ("global" | "project": whose config holds it) and, unless `scope: "global"`
  // was asked, `projectEnabled` (false iff the addressed project switched it off). `enabled` stays the server's own flag.
  // A project server another tool's repo file declares (`.mcp.json`, `.cursor/mcp.json`, `.vscode/mcp.json`) carries
  // `readOnly: true` and `sourcePath` (project-relative file): edit and remove are refused, a project switch-off goes
  // into `projectDisabledMcpServers`.
  // A project row that launches what the app's switched-off server of that name launches carries `offInApp: true`:
  // it reads `enabled: false`, and switching it on for the project does not start it.
  listMcpServers: {
    params: { workspaceRoot?: string; scope?: IpcSwitchScope } | undefined;
    result: { servers: unknown[]; switches?: IpcSwitchesWire };
  };
  listMcpConnectorCatalog: {
    /** As for `listMcpServers`: `installed` is judged against that listing. */
    params: { workspaceRoot?: string; scope?: IpcSwitchScope } | undefined;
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
  /**
   * `scope: "global"` flips the app's server (global config) only. `scope: "project"` flips the `enabled` of a
   * server the project's own config holds; any other server (app-wide, bundled) is added to / removed from the
   * project's `projectDisabledMcpServers` and stays as it is for every other project. Without `scope`, a call that
   * names a `workspaceRoot` acts as `"project"`; a call without either keeps the legacy reach (the project's
   * own server, else the app's).
   */
  toggleMcpServer: {
    params: { name: string; enabled: boolean; workspaceRoot?: string; scope?: IpcSwitchScope };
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
    result: { success: boolean; envNames?: string[]; headerNames?: string[] };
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
      | { success: true; result: import("../../contracts/mcp-app-meta.js").McpAppToolResult }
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
