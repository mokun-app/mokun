/**
 * Curated remote MCP connector recipes for the GUI catalog.
 *
 * Extends the MCP add path — not a plugin store. Connect writes the same
 * mcp.json the Add panel already accepts; OAuth stays `oauth-provider.ts`;
 * chat prefix pins stay off until the user or model enables the server in a
 * session. Local stdio recipes are not catalog tiles (Add Server JSON only).
 * Brand marks live in `connector-icons.ts` (official vendor marks, sourced per entry).
 */

import { mcpConnectorIconSvg } from "./connector-icons.js";
import { REMOTE_CONNECTORS, type RemoteSpec } from "./connector-catalog-specs.js";

export type McpConnectorKind = "remote";
export type McpConnectorAuth = "oauth";
export type McpConnectorScope = "global";

export type McpConnectorCatalogEntry = {
  id: string;
  /** mcp.json server name (also the live client id). */
  name: string;
  title: string;
  subtitle: string;
  vendor: string;
  kind: McpConnectorKind;
  auth: McpConnectorAuth;
  /** SF Symbol fallback when `iconSvg` cannot be rasterized. */
  systemImage: string;
  /** Official vendor mark as SVG (Simple Icons or the vendor's brand assets); empty when none exists. */
  iconSvg: string;
  docsUrl: string;
  defaultScope: McpConnectorScope;
  /** Claude Desktop-shaped JSON. OAuth remotes contain no secrets. */
  json: string;
};

function remoteJson(name: string, url: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        [name]: {
          transport: "http",
          url
        }
      }
    },
    null,
    2
  );
}

function remoteEntry(spec: RemoteSpec): McpConnectorCatalogEntry {
  return {
    ...spec,
    kind: "remote",
    auth: "oauth",
    defaultScope: "global",
    iconSvg: mcpConnectorIconSvg(spec.id),
    json: remoteJson(spec.name, spec.url)
  };
}

export const MCP_CONNECTOR_CATALOG: readonly McpConnectorCatalogEntry[] =
  REMOTE_CONNECTORS.map(remoteEntry);

export function listMcpConnectorCatalog(): {
  connectors: McpConnectorCatalogEntry[];
} {
  return { connectors: [...MCP_CONNECTOR_CATALOG] };
}

export function isMcpConnectorInstalled(
  entry: Pick<McpConnectorCatalogEntry, "name">,
  installedNames: Iterable<string>
): boolean {
  const installed = installedNames instanceof Set ? installedNames : new Set(installedNames);
  return installed.has(entry.name);
}
