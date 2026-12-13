/**
 * Composer-facing projection of live tool diagnostics from the agent-state
 * snapshot (`toolDiagnostics`): the MCP picker catalog. The chat builtin
 * surface is fixed and always on, so the composer shows no tool catalog.
 */
import { isRecord } from "./is-record.js";
import { uiText } from "../i18n/ui-text.js";

/** A change to the chat's composer pins (`patchSessionPins`); an omitted kind keeps its pins. */
export interface SessionPinsPatch {
  chatMcpServers?: string[];
}

export interface ComposerMcpEntry {
  serverId: string;
  toolCount: number;
  isConnected: boolean;
  isConfigEnabled: boolean;
}

export interface ToolDiagnosticsView {
  mcpConnectedServerNames: string[];
  mcpConfiguredServerNames: string[];
  /** Configured servers that are down or still wait for the user's approval. */
  mcpMissingServerNames: string[];
  mcpServerCatalog: Array<{ serverId: string; toolCount: number; loaded: boolean }>;
  mcpServers: Array<{ name: string; toolCount: number }>;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string" && entry.length > 0);
}

export const EMPTY_TOOL_DIAGNOSTICS: ToolDiagnosticsView = {
  mcpConnectedServerNames: [],
  mcpConfiguredServerNames: [],
  mcpMissingServerNames: [],
  mcpServerCatalog: [],
  mcpServers: []
};

export function readToolDiagnostics(value: unknown): ToolDiagnosticsView {
  if (!isRecord(value)) return EMPTY_TOOL_DIAGNOSTICS;
  const catalog: ToolDiagnosticsView["mcpServerCatalog"] = [];
  if (Array.isArray(value.mcpServerCatalog)) {
    for (const entry of value.mcpServerCatalog) {
      if (!isRecord(entry) || typeof entry.serverId !== "string") continue;
      catalog.push({
        serverId: entry.serverId,
        toolCount: typeof entry.toolCount === "number" ? entry.toolCount : 0,
        loaded: entry.loaded === true
      });
    }
  }
  const mcpServers: ToolDiagnosticsView["mcpServers"] = [];
  if (Array.isArray(value.mcpServers)) {
    for (const entry of value.mcpServers) {
      if (!isRecord(entry) || typeof entry.name !== "string") continue;
      mcpServers.push({
        name: entry.name,
        toolCount: typeof entry.toolCount === "number" ? entry.toolCount : 0
      });
    }
  }
  return {
    mcpConnectedServerNames: stringList(value.mcpConnectedServerNames),
    mcpConfiguredServerNames: stringList(value.mcpConfiguredServerNames),
    mcpMissingServerNames: stringList(value.mcpMissingServerNames),
    mcpServerCatalog: catalog,
    mcpServers
  };
}

/**
 * Merge mcp.json-style configured servers with live diagnostics (Swift
 * `ChatComposerMcpCatalog.build`). Prefer configured list; fill gaps from pins
 * and diagnostics so the picker always lists usable servers.
 */
export function buildComposerMcpCatalog(input: {
  configured: ReadonlyArray<{ name: string; enabled: boolean }>;
  diagnostics: ToolDiagnosticsView;
  pinnedServerIds: ReadonlySet<string>;
}): ComposerMcpEntry[] {
  const connected = new Set(input.diagnostics.mcpConnectedServerNames);
  const catalogById = new Map(
    input.diagnostics.mcpServerCatalog.map((entry) => [entry.serverId, entry])
  );
  const diagByName = new Map(input.diagnostics.mcpServers.map((entry) => [entry.name, entry]));
  const byId = new Map<string, ComposerMcpEntry>();

  for (const server of input.configured) {
    if (!server.enabled) continue;
    const tools =
      catalogById.get(server.name)?.toolCount ?? diagByName.get(server.name)?.toolCount ?? 0;
    byId.set(server.name, {
      serverId: server.name,
      toolCount: tools,
      isConnected: connected.has(server.name) || catalogById.get(server.name)?.loaded === true,
      isConfigEnabled: true
    });
  }

  const extras = new Set<string>([
    ...input.pinnedServerIds,
    ...connected,
    ...catalogById.keys(),
    ...input.diagnostics.mcpConfiguredServerNames
  ]);
  for (const id of extras) {
    if (byId.has(id)) continue;
    const tools = catalogById.get(id)?.toolCount ?? diagByName.get(id)?.toolCount ?? 0;
    byId.set(id, {
      serverId: id,
      toolCount: tools,
      isConnected: connected.has(id) || catalogById.get(id)?.loaded === true,
      isConfigEnabled: true
    });
  }

  return [...byId.values()].sort((a, b) =>
    a.serverId.localeCompare(b.serverId, undefined, { sensitivity: "base" })
  );
}

export function composerMcpStatusLabel(entry: ComposerMcpEntry): string {
  if (entry.isConnected) {
    return entry.toolCount > 0
      ? uiText("app.domain.mcpStatus.toolsConnected", { count: entry.toolCount })
      : uiText("app.domain.mcpStatus.connected");
  }
  if (!entry.isConfigEnabled) return uiText("app.domain.mcpStatus.disabled");
  if (entry.toolCount > 0) {
    return uiText("app.domain.mcpStatus.toolsNotConnected", { count: entry.toolCount });
  }
  return uiText("app.domain.mcpStatus.notConnected");
}

export function displayMcpServerName(serverId: string): string {
  const cleaned = serverId.replace(/[-_]/g, " ");
  const words = cleaned
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      const lower = word.toLowerCase();
      if (lower === "mcp") return "MCP";
      return word.charAt(0).toUpperCase() + word.slice(1);
    });
  return words.join(" ") || serverId;
}
