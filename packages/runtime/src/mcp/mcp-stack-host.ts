/** What a project's MCP stack hands its chats, and what it needs from the runtime around it. */

import type { McpClientHandlers } from "./mcp-capabilities.js";
import type { McpClientPool } from "./mcp-client-pool.js";
import type { mirrorMcpServerSkills, removeMcpSkillMirror } from "./mcp-skill-mirror.js";
import type { StdioMcpClient } from "./stdio-client.js";
import type { ToolImageDeps } from "../tools/tool-result-vision.js";
import type { createEnabledMcpClient, loadEnabledMcpServers } from "./mcp-runtime.js";
import type { BridgedMcpTool } from "./mcp-connected-servers.js";
import type { McpStack } from "./mcp-stack.js";

/** What a chat of the project is handed: tools and the name lists that describe them, derived once. */
export interface McpSurface {
  tools: BridgedMcpTool[];
  pinned: string[];
  configured: string[];
  connected: string[];
  disabledNames: string[];
  disabledTools: Record<string, string[]>;
}

/** The disk and process work of a stack. */
export interface McpStackIo {
  loadEnabledServers: typeof loadEnabledMcpServers;
  createClient: typeof createEnabledMcpClient;
  mirrorSkills: typeof mirrorMcpServerSkills;
  removeSkillMirror: typeof removeMcpSkillMirror;
}

/** What a stack needs from the runtime around it. */
export interface McpStackHost {
  readonly configDir: string;
  readonly isChatMode: boolean;
  readonly workspaceRoot: string;
  readonly pool: McpClientPool<McpStack>;
  /** The project's own `mcpEnabled` (it inherits the process value until it stores one). */
  mcpEnabled(root: string): boolean;
  /** Server names the project switched off for itself (its own settings file). */
  disabledServersOf(root: string): string[];
  /** Handlers for a pooled client, answering for every stack that holds it. */
  handlersFor(holders: () => ReadonlySet<McpStack>): McpClientHandlers;
  /** The stack's surface changed: push it to the project's chats. */
  surfaceChanged(stack: McpStack): void;
  /** A server's circuit opened: the project's running chats drop its tools. */
  serverUnavailable(stack: McpStack, serverId: string): void;
  /** The project's mirrored MCP server skills changed on disk: its skill catalog is discovered again. */
  skillsChanged(root: string): void;
  /** A newer stack of the project exists: the mirror on disk is its, not the released stack's. */
  projectHasStack(root: string): boolean;
  /** The set of stacks holding pooled servers changed, and with it the roots those servers see. */
  rootsChanged(): void;
  reportError(source: string, error: unknown): void;
  /** Where an image in a tool result of `sessionId` is attached. */
  imageDepsFor(sessionId: string | undefined): ToolImageDeps;
  /** Reading the server config, starting a client and mirroring server skills: done by the host. */
  readonly io: McpStackIo;
  /** The workspace's code index, made ready before the first launch in code mode. */
  ensureCodegraphReady(root: string): Promise<void>;
  /** The client of the workspace's own CodeGraph server, attached under `id`. */
  createCodegraphClient(root: string, id: string): StdioMcpClient;
}
