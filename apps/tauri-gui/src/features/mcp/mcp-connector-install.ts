/**
 * Connector install detection — mirrors Swift
 * `McpConnectorCatalogEntry.isInstalled` / `normalizeMcpUrl`.
 */

export function normalizeMcpUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  let value = raw.trim();
  if (value.length === 0) return null;
  if (value.endsWith("/")) value = value.slice(0, -1);
  return value.toLowerCase();
}

/** First HTTP URL from Claude Desktop-shaped connector JSON. */
export function connectorHttpUrl(json: string): string | null {
  try {
    const parsed: unknown = JSON.parse(json);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    const servers = (parsed as { mcpServers?: unknown }).mcpServers;
    if (typeof servers !== "object" || servers === null || Array.isArray(servers)) return null;
    for (const entry of Object.values(servers as Record<string, unknown>)) {
      if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
      const url = (entry as { url?: unknown }).url;
      if (typeof url === "string" && url.length > 0) return url;
    }
  } catch {
    return null;
  }
  return null;
}

export function isConnectorInstalled(
  connector: { name: string; json: string },
  servers: ReadonlyArray<{ name: string; url?: string }>
): boolean {
  const want = normalizeMcpUrl(connectorHttpUrl(connector.json));
  return servers.some(
    (server) => server.name === connector.name && normalizeMcpUrl(server.url) === want
  );
}

/** Servers the user added from a config: neither bundled nor one of the catalog's connectors (Swift `customServerNames`). */
export function customServerNames(
  servers: ReadonlyArray<{ name: string; url?: string; bundled: boolean }>,
  connectors: ReadonlyArray<{ name: string; json: string }>
): string[] {
  return servers
    .filter(
      (server) =>
        !server.bundled &&
        !connectors.some((connector) => isConnectorInstalled(connector, [server]))
    )
    .map((server) => server.name);
}
