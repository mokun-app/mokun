/**
 * MCP wire model (`listMcpServers` / connector catalog rows), the action
 * port `McpView` consumes, and the defensive readers + JSON validation the
 * add/edit panels share. Malformed rows are dropped, never guessed.
 */
import { isRecord } from "../../domain/is-record.js";
import { uiText } from "../../i18n/ui-text.js";

export interface McpToolEntry {
  name: string;
  description: string;
  enabled: boolean;
}

export interface McpServerEntry {
  name: string;
  transport: string;
  enabled: boolean;
  /** Held off by the app: the same launch the app switched off (wire `offInApp`). */
  offInApp?: boolean;
  /** The user blocked this project server; switching it on asks about it again. */
  blocked?: boolean;
  /** Project scope only: false when this project switched the server off (wire `projectEnabled`). */
  projectEnabled?: boolean;
  scope?: string;
  /** A project server read from another tool's file: switchable here, edited only in that file. */
  readOnly?: boolean;
  /** That file, relative to the project (`.mcp.json`, `.cursor/mcp.json`). */
  sourcePath?: string;
  bundled: boolean;
  connected?: boolean;
  /** A stored sign-in cannot be used and nobody asked for a new one (wire `needsSignIn`). */
  needsSignIn?: boolean;
  /** Why: `not_signed_in`, `token_rejected` or `key_store_locked`. */
  signInReason?: string;
  /** Why an enabled server is not connected, from the runtime's health record (wire `connectError`). */
  connectError?: string;
  /** A project's server held back until the running chat finishes (wire `awaitsIdleChat`). */
  awaitsIdleChat?: boolean;
  url?: string;
  command?: string;
  /** Names of the stored environment variables and headers; their values never stay in the client. */
  envNames?: string[];
  headerNames?: string[];
  /** Stdio server starts in the project folder (`startInProject` in the user's mcp.json). */
  startInProject?: boolean;
  /** Bundled surface allow-list (`["code"]` → CODE badge, Swift `isCodeOnlyBundled`). */
  surfaces?: string[];
  /** Per-tool deny list (server config, runtime `setMcpDisabledTools`). */
  disabledTools?: string[];
  /** Live tool inventory + leftover deny-listed names (`mcp-tool-policy`). */
  tools?: McpToolEntry[];
}

export interface McpConnectorEntry {
  id: string;
  /** mcp.json server name (Swift `McpConnectorCatalogEntry.name`). */
  name: string;
  title: string;
  subtitle: string;
  vendor: string;
  auth: string;
  kind: string;
  json: string;
  /** A configured server has this connector's name and address (the runtime's check). */
  installed: boolean;
  /** Official vendor mark SVG from the runtime connector catalog. */
  iconSvg?: string;
}

export interface McpActions {
  list: () => Promise<McpServerEntry[]>;
  /** `scope`: whose switch it is — the app's server flag, or this project's own say. */
  toggle: (name: string, enabled: boolean, scope: "global" | "project") => Promise<boolean>;
  /** Explicit per-server reconnect (canonical `reconnectMcpServer` IPC). */
  reconnect: (name: string) => Promise<boolean>;
  /** Canonical `updateMcpServer` — JSON + scope of the edited server. */
  update: (name: string, json: string, scope?: string) => Promise<boolean>;
  /** Canonical `setMcpDisabledTools` per-tool deny list (bundled included). */
  setDisabledTools: (name: string, disabledTools: string[]) => Promise<boolean>;
  addJson: (
    json: string,
    scope: "global" | "project",
    options?: { waitForAttach?: boolean }
  ) => Promise<boolean>;
  remove: (name: string) => Promise<boolean>;
  connectors: () => Promise<McpConnectorEntry[]>;
  /** Side-effect-free `probeMcpServer` ("Test connection") for pasted JSON. */
  probe?: (json: string) => Promise<McpProbeSummary>;
}

/** Runtime presentation scalars of a probe (`mcp-preflight-summary.ts`) — rendered verbatim. */
export interface McpProbeSummary {
  headline: string;
  tone: "ok" | "attention" | "error";
  lines: string[];
}

export function readMcpProbeSummary(value: unknown): McpProbeSummary | null {
  if (!isRecord(value) || typeof value.headline !== "string") return null;
  const tone = value.tone === "ok" || value.tone === "attention" ? value.tone : "error";
  const lines = Array.isArray(value.lines)
    ? value.lines.filter((line): line is string => typeof line === "string")
    : [];
  return { headline: value.headline, tone, lines };
}

/** The one quiet status of a connector that needs a sign-in; null for every other row (Swift `signInStatus`). */
export function mcpSignInStatus(server: McpServerEntry): string | null {
  if (server.needsSignIn !== true) return null;
  return uiText(
    server.signInReason === "key_store_locked"
      ? "mcp.rows.signInUnavailable"
      : "mcp.rows.needsSignIn"
  );
}

/** Enabled, but the live bridge lists nothing and no sign-in is pending — the one state a reconnect can fix (Swift `needsReconnect`). */
export function mcpNeedsReconnect(server: McpServerEntry): boolean {
  return server.enabled && server.connected === false && server.needsSignIn !== true;
}

/** What a project's switch means for one row of "In this project". */
export interface McpProjectState {
  /** The server runs in this project. */
  on: boolean;
  /** The app switched a global server off: nothing a project can do (shown inactive, no working switch). */
  offInApp: boolean;
  /** The server belongs to this project; false: an app server or a bundled one. */
  projectOwned: boolean;
  /** Edit and delete are offered: a project's own server, unless another tool's file owns it. */
  editable: boolean;
}

export function mcpProjectState(server: McpServerEntry): McpProjectState {
  const projectOwned = !server.bundled && server.scope !== undefined && server.scope !== "global";
  const editable = projectOwned && server.readOnly !== true;
  const offInApp = server.offInApp === true || (!projectOwned && !server.enabled);
  if (editable) {
    return { on: server.enabled && !offInApp, offInApp, projectOwned, editable };
  }
  return {
    on: server.enabled && !offInApp && server.projectEnabled !== false,
    offInApp,
    projectOwned,
    editable
  };
}

/** The row after a project switch flipped: an editable project server flips `enabled`, any other its `projectEnabled`. */
export function withProjectSwitch(server: McpServerEntry, on: boolean): McpServerEntry {
  return mcpProjectState(server).editable
    ? { ...server, enabled: on }
    : { ...server, projectEnabled: on };
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function keyNames(value: unknown): string[] | undefined {
  const names = isRecord(value) ? Object.keys(value) : [];
  return names.length > 0 ? names : undefined;
}

export function readMcpServer(value: unknown): McpServerEntry | null {
  if (!isRecord(value)) return null;
  if (typeof value.name !== "string" || value.name.length === 0) return null;
  const envNames = keyNames(value.env);
  const headerNames = keyNames(value.headers);
  return {
    ...(envNames ? { envNames } : {}),
    ...(headerNames ? { headerNames } : {}),
    name: value.name,
    transport: typeof value.transport === "string" ? value.transport : "stdio",
    enabled: value.enabled === true,
    ...(typeof value.projectEnabled === "boolean" ? { projectEnabled: value.projectEnabled } : {}),
    bundled: value.bundled === true,
    ...(value.readOnly === true ? { readOnly: true } : {}),
    ...(value.offInApp === true ? { offInApp: true } : {}),
    ...(value.blocked === true ? { blocked: true } : {}),
    ...(optionalString(value.sourcePath) ? { sourcePath: value.sourcePath as string } : {}),
    ...(optionalString(value.scope) ? { scope: value.scope as string } : {}),
    ...(typeof value.connected === "boolean" ? { connected: value.connected } : {}),
    ...(value.awaitsIdleChat === true ? { awaitsIdleChat: true } : {}),
    ...(value.needsSignIn === true ? { needsSignIn: true } : {}),
    ...(optionalString(value.signInReason) ? { signInReason: value.signInReason as string } : {}),
    ...(optionalString(value.connectError) ? { connectError: value.connectError as string } : {}),
    ...(optionalString(value.url) ? { url: value.url as string } : {}),
    ...(optionalString(value.command) ? { command: value.command as string } : {}),
    ...(value.startInProject === true ? { startInProject: true } : {}),
    ...(Array.isArray(value.surfaces)
      ? {
          surfaces: (value.surfaces as unknown[]).filter(
            (surface): surface is string => typeof surface === "string"
          )
        }
      : {}),
    ...(Array.isArray(value.disabledTools)
      ? {
          disabledTools: (value.disabledTools as unknown[]).filter(
            (tool): tool is string => typeof tool === "string"
          )
        }
      : {}),
    ...(Array.isArray(value.tools) ? { tools: readMcpTools(value.tools) } : {})
  };
}

function readMcpTools(raw: unknown[]): McpToolEntry[] {
  return raw
    .filter(isRecord)
    .filter((entry) => typeof entry.name === "string")
    .map((entry) => ({
      name: entry.name as string,
      description: typeof entry.description === "string" ? entry.description : "",
      enabled: entry.enabled === true
    }));
}

export function readMcpConnector(value: unknown): McpConnectorEntry | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || typeof value.title !== "string") return null;
  if (typeof value.json !== "string" || value.json.length === 0) return null;
  return {
    id: value.id,
    name: typeof value.name === "string" && value.name.length > 0 ? value.name : value.id,
    title: value.title,
    subtitle: typeof value.subtitle === "string" ? value.subtitle : "",
    vendor: typeof value.vendor === "string" ? value.vendor : "",
    auth: typeof value.auth === "string" ? value.auth : "",
    kind: typeof value.kind === "string" ? value.kind : "",
    json: value.json,
    installed: value.installed === true,
    ...(typeof value.iconSvg === "string" && value.iconSvg.trim().startsWith("<svg")
      ? { iconSvg: value.iconSvg }
      : {})
  };
}

/**
 * Prefill for the edit sheet (Swift `McpServerInfo.editableJSON`): the single
 * server object in the paste-accepted format the manager re-normalises.
 */
export function editableServerJson(server: McpServerEntry): string {
  const config: Record<string, unknown> = { transport: server.transport };
  if (server.command) config.command = server.command;
  if (server.url) config.url = server.url;
  if (server.startInProject) config.startInProject = true;
  if (server.disabledTools && server.disabledTools.length > 0) {
    config.disabledTools = server.disabledTools;
  }
  return JSON.stringify({ mcpServers: { [server.name]: config } }, null, 2);
}

function parseFirstServer(
  json: string
): { document: unknown; config: Record<string, unknown> } | null {
  try {
    const document: unknown = JSON.parse(json);
    if (!isRecord(document) || !isRecord(document.mcpServers)) return null;
    const first = Object.values(document.mcpServers)[0];
    return isRecord(first) ? { document, config: first } : null;
  } catch {
    return null;
  }
}

/**
 * Whether saving the edited JSON points the server at another address or program, which drops its
 * stored env variables and headers: the server manager's `pointsElsewhere` (transport, url,
 * command; arguments do not count) over its reading of one server object
 * (`normalizeMcpServerEntry`). Null while the JSON names no server.
 */
export function editPointsElsewhere(server: McpServerEntry, json: string): boolean | null {
  const config = parseFirstServer(json)?.config;
  if (!config) return null;
  const word = (value: unknown): string | undefined => optionalString(value);
  const kind = (value: string): string => (value === "http" ? "streamable-http" : value);
  const nested = isRecord(config.transport) ? config.transport : null;
  const url = word(nested?.url) ?? word(config.url) ?? word(config.serverUrl);
  const declared = nested
    ? (word(nested.type) ?? "streamable-http")
    : (word(config.transport) ?? word(config.type));
  const transport = declared ? kind(declared) : url ? "streamable-http" : "stdio";
  return (
    transport !== server.transport || url !== server.url || word(config.command) !== server.command
  );
}

/** Whether the edited server JSON asks to start in the project folder. */
export function readStartInProject(json: string): boolean {
  return parseFirstServer(json)?.config.startInProject === true;
}

/** The edited JSON with `startInProject` set or removed; unparseable JSON comes back unchanged. */
export function withStartInProject(json: string, on: boolean): string {
  const parsed = parseFirstServer(json);
  if (!parsed) return json;
  if (on) parsed.config.startInProject = true;
  else delete parsed.config.startInProject;
  return JSON.stringify(parsed.document, null, 2);
}

/**
 * The one refusal that needs no runtime: text that opens like JSON and does not
 * parse. Every other form (a server object in any shape, an address, an install
 * command) is the runtime's to read, and its refusal shows when saving.
 */
export function validateServerJson(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return null;
  try {
    JSON.parse(trimmed);
    return null;
  } catch {
    return uiText("mcp.validation.invalidJson");
  }
}
