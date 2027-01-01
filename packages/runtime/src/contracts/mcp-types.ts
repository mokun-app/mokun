export type McpTransport = "stdio" | "sse" | "streamable-http";

/**
 * Request timeout of a server entry that sets none; also the prior of its learned deadline.
 * @provenance prior
 */
export const DEFAULT_MCP_TIMEOUT_MS = 30_000;

export interface McpServerConfig {
  name: string;
  transport: McpTransport;
  enabled: boolean;
  timeoutMs: number;
  command?: string;
  args?: string[];
  url?: string;
  env?: Record<string, string>;
  headers?: Record<string, string>;
  /** Working directory for stdio MCP servers. Defaults to the user's home dir. */
  cwd?: string;
  /**
   * Start a stdio server in the workspace root (same as `cwd: "${workspaceFolder}"`).
   * Project files can then influence how a launcher starts, so it is the user's
   * opt-in; for a repo server it is part of the launch digest.
   */
  startInProject?: boolean;
  /**
   * OAuth options for remote (sse/streamable-http) servers. Omit for the
   * default dynamic-registration + browser (authorization_code) flow. Set
   * `clientId`/`clientSecret` for a pre-registered static client, or
   * `grantType: "client_credentials"` for headless service-account auth.
   */
  oauth?: McpOAuthConfig;
  /**
   * Raw tool names (as the server lists them, not `mcp_<id>_…`) the user has
   * turned off. Deny-list: new tools stay on until explicitly disabled.
   */
  disabledTools?: string[];
}

export interface McpOAuthConfig {
  grantType?: "authorization_code" | "client_credentials";
  clientId?: string;
  clientSecret?: string;
  /** https URL of a Client ID Metadata Document (CIMD) to use as the client id. */
  clientMetadataUrl?: string;
  scope?: string;
  /**
   * Pin the loopback callback port (1024–65535) for authorization servers
   * that accept exactly one exact redirect URI; the URI to register there is
   * `http://127.0.0.1:<port>/callback`.
   */
  callbackPort?: number;
}

export interface McpConfigFile {
  schemaVersion: string;
  servers: McpServerConfig[];
}

export type McpSourceKind = "global" | "project" | "fragment";

export interface McpValidationIssue {
  severity: "error" | "warning";
  filePath: string;
  message: string;
  serverName?: string;
}

export interface McpSourceConfig {
  kind: McpSourceKind;
  filePath: string;
  priority: number;
  order: number;
  config: McpConfigFile;
}

export interface McpMergeWarning {
  serverName: string;
  winnerPath: string;
  replacedPath: string;
  reason: string;
}

export interface EffectiveMcpConfig {
  schemaVersion: string;
  generatedAt: number;
  servers: McpServerConfig[];
}

export interface McpBuildResult {
  effective: EffectiveMcpConfig;
  issues: McpValidationIssue[];
  warnings: McpMergeWarning[];
  /** Repo-sourced servers withheld until user trusts them. */
  pendingServers?: PendingMcpServer[];
  /** Repo-sourced servers the user approved for this workspace: the only ones that may run in it. */
  trustedRepoNames?: string[];
  /** Built-in servers the user switched on for this workspace because its repo asks for one of the name. */
  grantedBuiltins?: string[];
  /** Config files that exist but yielded no source (mid-write, invalid JSON): their servers are absent, not removed. */
  unreadable?: string[];
}

export interface PendingMcpServer {
  server: McpServerConfig;
  sourceKind: "project" | "fragment";
  sourcePath: string;
  commandSummary: string;
  /** `mcpServerLaunchDigest` the trust gate compared; the wire echoes it back for the approval. */
  launchDigest?: string;
  /**
   * The global config has a server of this name that launches differently; it
   * keeps running until this one is trusted for this workspace.
   */
  replacesGlobal?: boolean;
  /** The name belongs to a built-in server: a repo cannot take it over, only block it. */
  reservedName?: boolean;
}

/** How a bridged MCP tool's description opens, so the model sees which server it belongs to. */
export const mcpDescriptionPrefix = (serverId: string): string => `[MCP: ${serverId}] `;
