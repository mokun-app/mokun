/**
 * `call_mcp_tool` resolution — the execution half of the hybrid MCP route.
 *
 * A call is ADMITTED only for a ready tool of a `call`-route server whose
 * arguments validate against the server's own input schema. The orchestrator
 * then rewrites the call into the bridged `mcp_<server>_<tool>` call with the
 * same call id BEFORE the guard spine (`capability-call-admission.ts`), so
 * PreToolUse hooks, plan mode, the permission dialog and always-allow list,
 * tool-result budget, labels, and read-only sub-agent rules all see the inner
 * tool exactly as a native call — there is no second permission identity.
 *
 * A switched-off chat builtin is admitted the same way and runs as itself.
 *
 * Everything else is a structured result the `call_mcp_tool` handler returns
 * (or, for a catalog connector the user has not connected, a consent ask). An
 * unknown name and a settings-disabled one produce the same bytes.
 */

import type { McpConnectorCatalogEntry } from "../mcp/connector-catalog.js";
import { normalizeWireArguments } from "../agent/airlock/wire-normalizer.js";
import { validateToolArguments } from "../agent/airlock/schema-validator.js";
import {
  connectorStatus,
  findCapabilityConnector,
  findCapabilityTool,
  listCapabilityTools,
  mcpSchemaDigest,
  type McpCapabilityState,
  type ResolvedMcpTool
} from "./mcp-capability-search.js";

export type McpCapabilityCallVerdict =
  | {
      kind: "admit";
      resolved: ResolvedMcpTool;
      /** Normalized, schema-valid arguments for the inner call. */
      argumentsJson: string;
    }
  | { kind: "connect"; connector: McpConnectorCatalogEntry }
  | { kind: "reject"; result: Record<string, unknown> };

export interface McpCapabilityCallArgs {
  name?: unknown;
  arguments?: unknown;
  schemaDigest?: unknown;
}

function reject(code: string, fields: Record<string, unknown>): McpCapabilityCallVerdict {
  return { kind: "reject", result: { success: false, code, ...fields } };
}

function unknownTool(name: string): McpCapabilityCallVerdict {
  return reject("unknown_tool", {
    name,
    hint: "No MCP tool or connector has this name. Call search_mcp_tools and use a returned name exactly."
  });
}

/** Object or JSON-stringified object (local models stringify nested args). */
function argumentsSource(value: unknown): string | null {
  if (value === undefined || value === null) return "{}";
  if (typeof value === "string") return value.trim() ? value : "{}";
  if (typeof value === "object" && !Array.isArray(value)) return JSON.stringify(value);
  return null;
}

export interface McpCapabilityCallOptions {
  /**
   * A `run_mcp_script` call: a native-route tool is admitted too — the
   * program cannot call the tool's own wire entry, and it is the same tool.
   */
  anyRoute?: boolean;
}

export function resolveMcpCapabilityCall(
  state: McpCapabilityState,
  args: McpCapabilityCallArgs,
  options: McpCapabilityCallOptions = {}
): McpCapabilityCallVerdict {
  const name = typeof args.name === "string" ? args.name.trim() : "";
  if (!name) {
    return reject("invalid_arguments", {
      error: "call_mcp_tool requires name",
      hint: 'Pass the exact name search_mcp_tools returned, e.g. "server/tool".'
    });
  }
  const resolved = findCapabilityTool(state, name);
  if (!resolved) {
    const connector = findCapabilityConnector(state, name);
    if (!connector) return unknownTool(name);
    const status = connectorStatus(state, connector, listCapabilityTools(state));
    if (status === "needs_connection") return { kind: "connect", connector };
    if (status === "needs_auth") {
      return reject("needs_auth", {
        name,
        hint: `${connector.title} is added but not signed in. Ask the user to finish sign-in under Connectors, then search again.`
      });
    }
    if (status === "unavailable") {
      return reject("unavailable", {
        name,
        hint: `${connector.title} is unreachable right now. Tell the user; do not retry.`
      });
    }
    // Connected connector named without a tool.
    return reject("tool_required", {
      name,
      hint: `${connector.title} is connected. Call search_mcp_tools to pick one of its tools, then pass "${connector.name}/<tool>".`
    });
  }
  if (resolved.builtin && options.anyRoute === true) {
    return reject("not_in_script", {
      name: resolved.qualifiedName,
      hint: `${resolved.qualifiedName} is a Mokun tool, not an integration: call it with call_mcp_tool outside the script.`
    });
  }
  if (state.unavailableServerIds.has(resolved.serverId)) {
    return reject("unavailable", {
      name: resolved.qualifiedName,
      hint: `Server ${resolved.serverId} is unreachable right now. Tell the user; do not retry.`
    });
  }
  if (resolved.route === "native" && options.anyRoute !== true) {
    return reject("use_native_tool", {
      name: resolved.qualifiedName,
      tool: resolved.tool.name,
      hint: state.wireToolNames.has(resolved.tool.name)
        ? `This tool is already loaded: call \`${resolved.tool.name}\` directly.`
        : `This server is small: call enable_mcp_server with server "${resolved.serverId}", then \`${resolved.tool.name}\`.`
    });
  }
  const schema = resolved.tool.parameters;
  const currentDigest = mcpSchemaDigest(schema);
  const requestedDigest = typeof args.schemaDigest === "string" ? args.schemaDigest.trim() : "";
  if (requestedDigest && requestedDigest !== currentDigest) {
    return reject("schema_changed", {
      name: resolved.qualifiedName,
      schemaDigest: currentDigest,
      hint: "The server changed this tool since you searched. Call search_mcp_tools again and rebuild the arguments from the new inputSchema."
    });
  }
  const source = argumentsSource(args.arguments);
  const wire = source === null ? null : normalizeWireArguments(source, schema);
  if (!wire) {
    return reject("invalid_arguments", {
      name: resolved.qualifiedName,
      error: "arguments must be a JSON object",
      ...(schema ? { inputSchema: schema } : {}),
      schemaDigest: currentDigest
    });
  }
  const validation = validateToolArguments(schema, wire.value);
  if (!validation.valid && !validation.unsupported) {
    return reject("invalid_arguments", {
      name: resolved.qualifiedName,
      errors: validation.errors.map((error) => `${error.path} ${error.message}`),
      ...(schema ? { inputSchema: schema } : {}),
      schemaDigest: currentDigest,
      hint: "Fix the arguments to match inputSchema and call again."
    });
  }
  return { kind: "admit", resolved, argumentsJson: JSON.stringify(wire.value) };
}
