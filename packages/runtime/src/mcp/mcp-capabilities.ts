import { pathToFileURL } from "node:url";

import {
  Client,
  UnsupportedProtocolVersionError,
  type ClientCapabilities,
  type DiscoverResult,
  type ElicitRequest,
  type ElicitResult,
  type ListChangedHandlers,
  type PriorDiscovery,
  type VersionNegotiationOptions
} from "@modelcontextprotocol/client";
import { SKILLS_EXTENSION_ID } from "@modelcontextprotocol/client/ext/skills";
import { MCP_APP_EXTENSION, MCP_APP_MIME_TYPE } from "../contracts/mcp-app-meta.js";
import type { McpOAuthNotice } from "../provider/oauth/oauth-provider.js";

/** A workspace root advertised to the server via `roots/list` (RFC: MCP roots). */
export interface McpRoot {
  /** A `file://` URI. */
  uri: string;
  name?: string;
}

/** What part of a server's listing changed (list_changed notifications). */
export type McpListKind = "tools" | "resources" | "prompts";

export type McpClientTransportKind = "stdio" | "streamable-http";

export interface CreateMcpClientOptions {
  versionNegotiation?: VersionNegotiationOptions;
}

/**
 * HTTP streamable-http probes for the 2026 protocol revision and falls back to 2025.
 * stdio opens legacy: `'auto'` on stdio spawns a sibling process for
 * `server/discover`, and 2025 servers that ignore unknown pre-initialize
 * methods stall until the probe timeout (CodeGraph, wikipedia-mcp, context7,
 * echo fixture). A stdio server that refuses `initialize` with
 * `UnsupportedProtocolVersion` is a 2026-only server: the client falls forward
 * to `'auto'` once and remembers the verdict (`stdioEraPrior`). SSE is a dying
 * transport — do not probe it.
 */
export function resolveMcpVersionNegotiation(
  transport: McpClientTransportKind
): VersionNegotiationOptions {
  return transport === "streamable-http" ? { mode: "auto" } : { mode: "legacy" };
}

/**
 * 2026-era verdicts of stdio launches, keyed by `stdioEraKey`. The spec lets a
 * client cache the era per stdio process; one runtime keeps it per launch, so
 * a 2026-only server pays its refused `initialize` once, and every reconnect
 * adopts the discover result with zero round trips. Only modern verdicts are
 * kept: a legacy one would go stale silently when the server upgrades.
 */
const stdioModernEras = new Map<string, DiscoverResult>();

/** One launch of a stdio server: what is spawned, how, and where. */
export function stdioEraKey(spawn: {
  command: string;
  args: readonly string[];
  cwd?: string | undefined;
}): string {
  return JSON.stringify([spawn.command, spawn.args, spawn.cwd ?? ""]);
}

/** The `connect({ prior })` verdict for a stdio launch. */
export function stdioEraPrior(key: string): PriorDiscovery {
  const discover = stdioModernEras.get(key);
  return discover ? { kind: "modern", discover } : { kind: "legacy" };
}

export function rememberStdioModernEra(key: string, discover: DiscoverResult): void {
  stdioModernEras.set(key, discover);
}

/** A reconnect on the adopted verdict failed: the next connect starts from `initialize` again. */
export function forgetStdioEra(key: string): void {
  stdioModernEras.delete(key);
}

/** The server answered `initialize` with "unsupported protocol version": it speaks only 2026+ revisions. */
export function refusesLegacyHandshake(error: unknown): boolean {
  return error instanceof UnsupportedProtocolVersionError;
}

function listChangedHandlers(
  serverId: string,
  onListChanged: (serverId: string, kind: McpListKind) => void
): ListChangedHandlers {
  return {
    tools: { onChanged: () => onListChanged(serverId, "tools") },
    resources: { onChanged: () => onListChanged(serverId, "resources") },
    prompts: { onChanged: () => onListChanged(serverId, "prompts") }
  };
}

/**
 * Client-side handlers for the MCP capabilities Mokun can service on behalf of
 * a server. Each handler is optional; a capability is advertised to the server
 * only when the matching handler is supplied. This keeps the declaration honest
 * — Mokun does not offer `sampling` (a server-driven side request would evict
 * the local model's KV slot) — and is the single seam
 * where roots / elicitation / list-change behavior is wired for *every*
 * transport (stdio and http alike), so new transports inherit it for free.
 */
export interface McpClientHandlers {
  /** Workspace roots exposed to the server (`roots/list`). */
  roots?: () => McpRoot[] | Promise<McpRoot[]>;
  /** Structured user input mid-tool-call (`elicitation/create`), from `serverId`. */
  elicitation?: (
    params: ElicitRequest["params"],
    context: { serverId: string }
  ) => Promise<ElicitResult>;
  /**
   * Fires when a server announces its tool/resource/prompt list changed. Mokun
   * lists a server's surface only at connect, so without this a server with
   * dynamic tools goes stale until a manual reload.
   */
  onListChanged?: (serverId: string, kind: McpListKind) => void;
  /** A sign-in for `serverId` that deviates from its config; the host tells the user. */
  onOAuthNotice?: (serverId: string, notice: McpOAuthNotice) => void;
  /**
   * The host renders MCP Apps views (`io.modelcontextprotocol/ui`): tools may
   * bind `ui://` resources and app-only tools. Set by GUI hosts only — a
   * headless host has nowhere to show a view.
   */
  mcpApps?: boolean;
  /**
   * The host mirrors the server's skills into its catalog (Skills extension,
   * `mcp-skill-mirror.ts`). Set by GUI hosts, which own the catalog.
   */
  skills?: boolean;
}

/**
 * The host's roots plus `folders` the server's own config names. A server may
 * let `roots/list` replace its command-line folders (the spec allows it), so
 * leaving a configured folder out would revoke what the user granted. Only a
 * host that offers roots at all gets them extended.
 */
export function withConfiguredRoots(
  handlers: McpClientHandlers | undefined,
  folders: () => readonly string[]
): McpClientHandlers | undefined {
  const hostRoots = handlers?.roots;
  if (!hostRoots) return handlers;
  return {
    ...handlers,
    roots: async () => {
      const roots = await hostRoots();
      const seen = new Set(roots.map((root) => root.uri));
      for (const folder of folders()) {
        const uri = pathToFileURL(folder).href;
        if (seen.has(uri)) continue;
        seen.add(uri);
        roots.push({ uri, name: "configured folder" });
      }
      return roots;
    }
  };
}

/**
 * Build the client capability object from the supplied handlers. A capability
 * is present iff its handler is — advertising a capability we cannot fulfil is
 * how agentic servers silently break.
 */
export function buildClientCapabilities(handlers?: McpClientHandlers): ClientCapabilities {
  const capabilities: ClientCapabilities = {};
  // listChanged: granted folders change while a server runs (a chat picks a
  // working folder); the bridge announces it (`McpToolBridge.notifyRootsChanged`).
  if (handlers?.roots) capabilities.roots = { listChanged: true };
  if (handlers?.elicitation) capabilities.elicitation = {};
  const extensions: NonNullable<ClientCapabilities["extensions"]> = {};
  if (handlers?.mcpApps) extensions[MCP_APP_EXTENSION] = { mimeTypes: [MCP_APP_MIME_TYPE] };
  if (handlers?.skills) extensions[SKILLS_EXTENSION_ID] = {};
  if (Object.keys(extensions).length > 0) capabilities.extensions = extensions;
  return capabilities;
}

/**
 * Construct an MCP `Client` with Mokun's capabilities declared and the matching
 * request/notification handlers registered. This is the one place client
 * capabilities live — every transport calls it instead of `new Client(...)`.
 */
export function createMcpClient(
  serverId: string,
  handlers?: McpClientHandlers,
  options?: CreateMcpClientOptions
): Client {
  const client = new Client(
    { name: "mokun-agent", version: "0.1.0" },
    {
      capabilities: buildClientCapabilities(handlers),
      // Absent/≤0 ttl is immediately stale. Pin 0 so a 2026 cache hint cannot
      // serve a reshuffled tools/list into the KV prefix.
      defaultCacheTtlMs: 0,
      ...(options?.versionNegotiation ? { versionNegotiation: options.versionNegotiation } : {}),
      ...(handlers?.onListChanged
        ? { listChanged: listChangedHandlers(serverId, handlers.onListChanged) }
        : {})
      // inputRequired.autoFulfill stays the SDK default (on). 2026
      // input_required elicitation hits the same elicitation/create handler.
      // Sampling is not registered, so a sampling MRTR leg fails closed.
    }
  );

  if (handlers?.roots) {
    const rootsHandler = handlers.roots;
    client.setRequestHandler("roots/list", async () => ({ roots: await rootsHandler() }));
  }

  if (handlers?.elicitation) {
    const elicitationHandler = handlers.elicitation;
    client.setRequestHandler("elicitation/create", (request) =>
      elicitationHandler(request.params, { serverId })
    );
  }

  if (handlers?.onListChanged) {
    const onListChanged = handlers.onListChanged;
    client.setNotificationHandler("notifications/tools/list_changed", () =>
      onListChanged(serverId, "tools")
    );
    client.setNotificationHandler("notifications/resources/list_changed", () =>
      onListChanged(serverId, "resources")
    );
    client.setNotificationHandler("notifications/prompts/list_changed", () =>
      onListChanged(serverId, "prompts")
    );
  }

  return client;
}
