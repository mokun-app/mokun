import type { McpbInstallResult, McpbPreview } from "../mcp/mcpb-install.js";
import type { McpProbeTarget, McpStdioProbeTarget } from "../mcp/mcp-preflight.js";
import type { PendingMcpServerWire } from "../mcp/project-trust.js";
import type { HookSourceApproval, ProjectHooksPayload } from "../agent/hooks/project-hooks.js";
import type { ProjectExtras } from "../agent/project-extras.js";
import type { SkillHookApproval } from "../skills/skill-hook-consent.js";
import type { SkillExportResult } from "../skills/skill-exporter.js";
import type { ClaudePluginPort, SetupSharePort } from "../backup/setup-share-port.js";
import type { SkillFileContent, SkillFileNode } from "../skills/skill-files.js";
import type { SkillService } from "../skills/service.js";
import type { SkillInstallWireResult, SkillWireDetail, SkillWireRow } from "./skill-wire.js";
import type { ProjectWorkspaceOp, ScopedProjectOp, WithProjectRoot } from "./project-op-types.js";
import type { IpcSwitchScope, IpcSwitchesWire } from "../contracts/switch-wire.js";

/** One connector row of `listMcpServers`: its config fields plus the live state the host adds. */
type McpServerRow = Record<string, unknown> & { name: string };

/**
 * The names (never the values) of the env variables and headers a server keeps
 * after an edit, so a client can show what still goes to it.
 */
export interface McpStoredValueNames {
  envNames: string[];
  headerNames: string[];
}

/** Skills, project and skill hooks, and MCP connectors. */
export interface IpcExtensionDeps {
  skillService?: SkillService | null;
  /** The skill methods take a chat project root; without one they act on the focused chat's project. */
  listSkills?: ScopedProjectOp<[], SkillWireRow[]>;
  switchesOf?: (workspaceRoot?: string, scope?: IpcSwitchScope) => IpcSwitchesWire;
  installSkill?: (
    params: WithProjectRoot<{ path: string; scope?: "global" | "project" }>
  ) => Promise<SkillInstallWireResult>;
  getSkill?: ProjectWorkspaceOp<[id: string], SkillWireDetail | null>;
  listSkillFiles?: ProjectWorkspaceOp<[id: string], { files: SkillFileNode[] }>;
  readSkillFile?: ProjectWorkspaceOp<[id: string, relativePath: string], SkillFileContent>;
  exportSkill?: (
    params: WithProjectRoot<{ id: string; destinationPath?: string }>
  ) => Promise<SkillExportResult>;
  deleteSkill?: ProjectWorkspaceOp<[id: string], { success: boolean; error?: string }>;
  setSkillEnabled?: (params: {
    id: string;
    enabled: boolean;
    workspaceRoot: string;
  }) => void | Promise<void>;
  searchSkillRegistry?: (params: { query?: string; page?: number }) => Promise<unknown>;
  getRegistrySkill?: (params: { namespace: string; slug: string }) => Promise<unknown>;
  installFromRegistry?: (
    params: WithProjectRoot<{
      namespace: string;
      slug: string;
      scope?: "global" | "project";
      acknowledgedRisks: boolean;
    }>
  ) => Promise<unknown>;
  /** "Share my setup" bundles (`backup/setup-share-port.ts`). */
  setupShare?: SetupSharePort;
  /** Claude Code plugins Mokun installs from a GitHub URL. */
  claudePlugins?: ClaudePluginPort;
  /** Markdown command files of the workspace (offered as `/<name>`). */
  listCommandFiles?: () => readonly import("../agent/command-files.js").CommandFile[];
  /** Ids of the slash commands the user ran last, newest first (`agent/recent-commands.ts`). */
  listRecentCommands?: () => readonly string[];
  /** Connected MCP servers' prompt templates (offered as `/mcp__<server>__<prompt>`). */
  listMcpPromptCommands?: () => Promise<import("../mcp/mcp-bridged-tool.js").McpPromptCommand[]>;
  /** `.mokun/hooks.json` plus whether the user approved it (hooks run only then). */
  getProjectHooks?: () => ProjectHooksPayload;
  /** What the open project brings along (`agent/project-extras.ts`). */
  getProjectExtras?: () => ProjectExtras;
  /** A local user's Settings save — writes the file AND records consent to it. */
  updateProjectHooks?: (json: string) => Promise<ProjectHooksPayload> | ProjectHooksPayload;
  /** A local user allowed the hooks of one source, shown with `hash`. */
  trustHookSource?: (source: HookSourceApproval) => ProjectHooksPayload;
  /** A local user switched one hook, or every hook of the project (no `hookId`). */
  switchProjectHook?: (change: { hookId?: string; on: boolean }) => ProjectHooksPayload;
  /** Skill-hook approvals for the current workspace (Mokun's config dir, never a repo file). */
  listSkillHookTrust?: () => SkillHookApproval[];
  /** Withdraw one skill's hook approval; running hooks stop, the next activation asks again. */
  revokeSkillHookTrust?: (skillId: string) => { revoked: boolean };
  /** Persist MCP tool names to the always-allow list and update the live lookup. */
  addMcpAllowedTools?: (toolNames: string[]) => void;
  listMcpServers?: (options?: {
    /** List this chat project's servers (its `.mokun/mcp.json`) instead of the active workspace's. */
    workspaceRoot?: string;
    scope?: IpcSwitchScope;
  }) => { servers: McpServerRow[] } | Promise<{ servers: McpServerRow[] }>;
  addMcpServer?: ScopedProjectOp<[json: string, waitForAttach?: boolean]>;
  addMcpServerGlobal?: (json: string, waitForAttach?: boolean) => void | Promise<void>;
  toggleMcpServer?: ProjectWorkspaceOp<[name: string, enabled: boolean, scope?: IpcSwitchScope]>;
  reconnectMcpServer?: ProjectWorkspaceOp<[name: string], { success: boolean; error?: string }>;
  updateMcpServer?: ProjectWorkspaceOp<
    [name: string, json: string, scope?: "global" | "project"],
    McpStoredValueNames
  >;
  removeMcpServer?: ProjectWorkspaceOp<[name: string]>;
  setMcpDisabledTools?: ProjectWorkspaceOp<[name: string, disabledTools: string[]]>;
  /** MCP Apps host (`mcp/mcp-app-view.ts`): live bridge + view tool policy. */
  mcpAppHost?: import("../mcp/mcp-app-view.js").McpAppHost;
  getPendingMcpProjectServers?: (options?: {
    workspaceRoot?: string;
  }) => { pending: PendingMcpServerWire[] } | Promise<{ pending: PendingMcpServerWire[] }>;
  trustMcpProjectServer?: (
    name: string,
    launchDigest: string,
    workspaceRoot?: string
  ) => void | Promise<void>;
  blockMcpProjectServer?: (name: string, workspaceRoot?: string) => void | Promise<void>;
  /** `.mcpb` bundles (`mcp/mcpb-install.ts`) under the host's bundles root. */
  previewMcpBundle?: (archivePath: string) => McpbPreview;
  /** Extracts and places the bundle; the processor then adds `serverJson` through `addMcpServer`. */
  installMcpBundle?: (input: {
    archivePath: string;
    expectedDigest: string;
    userConfig: Record<string, unknown>;
  }) => McpbInstallResult | Promise<McpbInstallResult>;
  /** Resolve pasted server JSON to a probe target with the add-server parser (`probeMcpServer`). */
  resolveMcpProbeTarget?: (json: string) => McpProbeTarget | McpStdioProbeTarget;
}
