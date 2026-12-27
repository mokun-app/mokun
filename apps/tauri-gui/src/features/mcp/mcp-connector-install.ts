/** Which configured servers are the user's own: what a connector is installed by is the runtime's `installed`. */

/** Servers the user added from a config: neither bundled nor one of the catalog's connectors (Swift `customServerNames`). */
export function customServerNames(
  servers: ReadonlyArray<{ name: string; bundled: boolean }>,
  connectors: ReadonlyArray<{ name: string; installed: boolean }>
): string[] {
  const connected = new Set(connectors.filter((c) => c.installed).map((c) => c.name));
  return servers
    .filter((server) => !server.bundled && !connected.has(server.name))
    .map((server) => server.name);
}
