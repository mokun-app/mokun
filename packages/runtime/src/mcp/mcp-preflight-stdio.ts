/**
 * "Test connection" for a stdio server: launched through `StdioMcpClient`, so
 * the child gets the environment, cwd and deadlines a real connect gets, then
 * initialize and the tool list, and the process is always shut down. Starting
 * the configured command is what adding the server does anyway; nothing is
 * persisted.
 */

import { capabilityNames, listProbeTools } from "./mcp-preflight-tools.js";
import type { McpProbeReport, McpStdioProbeTarget } from "./mcp-preflight.js";
import { StdioMcpClient } from "./stdio-client.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

/** Id the stdio probe's learned deadlines are filed under (no server name exists yet). */
const PROBE_SERVER_ID = "preflight";

export async function probeStdioServer(target: McpStdioProbeTarget): Promise<McpProbeReport> {
  const started = Date.now();
  const warnings: McpProbeReport["warnings"] = [];
  const report: McpProbeReport = {
    url: [target.command, ...(target.args ?? [])].join(" "),
    transport: "stdio",
    status: "error",
    initialize: "failed",
    auth: {
      required: false,
      requiredScopes: [],
      scopesSupported: [],
      authorizationServers: [],
      registration: "not_needed"
    },
    warnings,
    durationMs: 0
  };
  const client = new StdioMcpClient({
    id: PROBE_SERVER_ID,
    command: target.command,
    ...(target.args ? { args: target.args } : {}),
    ...(target.env ? { env: target.env } : {}),
    ...(target.cwd ? { cwd: target.cwd } : {}),
    ...(target.secretLookup ? { secretLookup: target.secretLookup } : {}),
    ...(target.timeoutMs !== undefined ? { timeoutMs: target.timeoutMs } : {})
  });
  try {
    await client.connect();
    report.initialize = "ok";
    report.status = "ready";
    const sdk = client.sdkClient;
    const version = sdk?.getServerVersion();
    const protocolVersion = sdk?.getNegotiatedProtocolVersion();
    report.server = {
      ...(version?.name ? { name: version.name } : {}),
      ...(version?.version ? { version: version.version } : {}),
      ...(protocolVersion ? { protocolVersion } : {}),
      capabilities: capabilityNames(sdk?.getServerCapabilities())
    };
    if (sdk?.getServerCapabilities()?.tools) {
      const tools = await listProbeTools(sdk, AbortSignal.timeout(client.deadlineMs("list")));
      if ("error" in tools) {
        warnings.push({ code: "tools_unavailable", message: unknownErrorMessage(tools.error) });
        report.tools = { count: 0, truncated: false, items: [] };
      } else {
        report.tools = tools;
      }
    }
  } catch (error) {
    warnings.push({ code: "start_failed", message: unknownErrorMessage(error) });
  } finally {
    await client.disconnect();
  }
  report.durationMs = Date.now() - started;
  return report;
}
