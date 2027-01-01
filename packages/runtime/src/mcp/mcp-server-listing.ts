/** The server list clients see: the app's entries, other tools' repo files and the project's own. */

import {
  bundledMcpSurfaces,
  isBundledMcpAvailableInSurface,
  isBundledMcpName,
  type BundledMcpSurface
} from "./bundled-mcp.js";
import type { ForeignMcpConfigRead } from "./foreign-repo-config.js";
import { mcpServerLaunchDigest, withGlobalSwitches } from "./project-trust.js";
import { withoutClientSecret } from "./mcp-server-edit.js";
import type { McpServerConfigLocal, McpServerListEntry } from "./mcp-server-manager.js";

/** One row per name; a repo entry named like a built-in server never runs, so the built-in row stands. */
export function composeMcpServerList(
  {
    appServers,
    foreign,
    project
  }: {
    appServers: McpServerConfigLocal[];
    foreign: ForeignMcpConfigRead[];
    project: McpServerConfigLocal[];
  },
  surface: BundledMcpSurface | undefined
): McpServerListEntry[] {
  const decorate = (
    server: McpServerConfigLocal,
    scope: "global" | "project"
  ): McpServerListEntry => {
    if (!isBundledMcpName(server.name)) {
      return { ...withoutClientSecret(server), scope };
    }
    return {
      ...server,
      scope,
      bundled: true,
      surfaces: [...bundledMcpSurfaces(server.name)]
    };
  };

  const appByName = new Map(appServers.map((server) => [server.name, server]));
  // Compared as stored: a row loses its client secret, which is part of the launch.
  const underAppSwitches = (server: McpServerConfigLocal): McpServerConfigLocal =>
    withGlobalSwitches(server, appByName.get(server.name));
  const offInApp = (server: McpServerConfigLocal): { offInApp?: true } => {
    const app = appByName.get(server.name);
    return app && !app.enabled && mcpServerLaunchDigest(app) === mcpServerLaunchDigest(server)
      ? { offInApp: true }
      : {};
  };
  const global = appServers.map((server) => decorate(server, "global"));
  const foreignRows = foreign.flatMap((file) =>
    file.servers.map((server): McpServerListEntry => ({
      ...withoutClientSecret(underAppSwitches(server)),
      ...offInApp(server),
      scope: "project",
      readOnly: true,
      sourcePath: file.relPath
    }))
  );
  const projectRows = project.map((server) => ({
    ...decorate(underAppSwitches(server), "project"),
    ...offInApp(server)
  }));
  const byName = new Map<string, McpServerListEntry>();
  const repoRows = [...foreignRows, ...projectRows].filter(
    (server) => !(isBundledMcpName(server.name) && appByName.has(server.name))
  );
  for (const server of [...global, ...repoRows]) byName.set(server.name, server);
  const all = [...byName.values()];
  if (!surface) return all;
  return all.filter(
    (server) => !server.bundled || isBundledMcpAvailableInSurface(server.name, surface)
  );
}
