/** What `probeMcpServer` dials for pasted server JSON: its first url, else its first command. */

import { expandMcpLaunchPath, resolveMcpLaunchCwd } from "./launch-path.js";
import type { McpProbeTarget, McpStdioProbeTarget } from "./mcp-preflight.js";
import type { McpServerConfigLocal } from "./mcp-server-manager.js";

export function probeTargetOf(
  servers: McpServerConfigLocal[],
  projectRoot: () => string
): McpProbeTarget | McpStdioProbeTarget {
  const remote = servers.find((server) => typeof server.url === "string" && server.url.length > 0);
  if (remote?.url) {
    return {
      url: remote.url,
      transport: remote.transport === "sse" ? "sse" : "streamable-http",
      ...(remote.headers ? { headers: remote.headers } : {}),
      ...(remote.oauth ? { oauth: remote.oauth } : {})
    };
  }
  const local = servers.find((server) => server.command?.trim());
  if (!local?.command) throw new Error("Test connection needs a server with a url or a command.");
  const root = projectRoot();
  const cwd = resolveMcpLaunchCwd(local, root);
  return {
    command: expandMcpLaunchPath(local.command, root),
    ...(local.args?.length
      ? { args: local.args.map((arg) => expandMcpLaunchPath(arg, root)) }
      : {}),
    ...(local.env ? { env: local.env } : {}),
    ...(cwd ? { cwd } : {})
  };
}
