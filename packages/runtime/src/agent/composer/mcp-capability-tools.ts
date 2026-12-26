/**
 * Controller half of `search_mcp_tools` / `call_mcp_tool` — the MCP task-tool
 * family beside `enable_mcp_server` (`mcp-task-tools.ts`). Reads the
 * controller's live MCP state; owns no second MCP stack:
 *
 * - search → `searchMcpCapabilities` over the bridge's tool list + connector catalog;
 * - call admission (orchestrator rewrite, `capability-call-admission.ts`) →
 *   `resolveMcpCapabilityCall`, the inner tool runs as `mcp_<server>_<tool>`;
 *   a deferred builtin runs as itself, through `call_mcp_tool` or by
 *   name, and stays off the wire for the whole conversation;
 * - call handler (not admitted) → the structured reason, or the connector
 *   consent through the runtime→GUI question channel (`parkUserInput` →
 *   `pendingUserInput`, a plain `choice` step every client already renders),
 *   then the same global add + background attach the Connectors tile uses.
 */

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import {
  MCP_CONNECTOR_CATALOG,
  type McpConnectorCatalogEntry
} from "../../mcp/connector-catalog.js";
import {
  normalizeMcpDisabledToolsByServer,
  resolvePinnedMcpServerIds
} from "../../tools/mcp-tool-policy.js";
import {
  SEARCH_MCP_TOOLS_DEFAULT_LIMIT,
  searchMcpCapabilities
} from "../../tools/mcp-capability-search.js";
import { listFailedMcpServers, type McpCapabilityState } from "../../tools/mcp-capability-state.js";
import { resolveMcpCapabilityCall } from "../mcp-capability-call.js";
import { redactSecretText } from "../../utils/redaction.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { OBSERVE_ONLY_BUILTIN_TOOLS } from "../../tools/tool-effects-read-only.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import type { SendComposerHost } from "./send-composer-host.js";
import type {
  AdmittedTool,
  CapabilityCallAdmission
} from "../orchestrator/capability-call-admission.js";
import { phrase, renderBasePhrase } from "../../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import { phrasedQuestion } from "../../display-catalog/user-input-phrases.js";

export const MCP_CONNECT_APPROVE_OPTION = {
  id: "connect",
  label: phrase("ask.mcp_connect.approve")
} as const;
export const MCP_CONNECT_DENY_OPTION = {
  id: "skip",
  label: phrase("ask.mcp_connect.deny")
} as const;

/** What the capability state reads: the MCP settings, live availability and the served tool block. */
export type McpCapabilityStateHost = Pick<
  SendComposerHost,
  | "deps"
  | "getTaskEnabledMcpServers"
  | "getToolDiagnostics"
  | "resolveMcpUnavailableServers"
  | "getDeferredBuiltinTools"
>;

export function buildMcpCapabilityState(host: McpCapabilityStateHost): McpCapabilityState {
  const { deps } = host;
  return {
    tools: deps.mcpTools ?? [],
    disabledServerIds: new Set(
      (deps.mcpDisabledServerNames ?? []).map((id) => id.trim()).filter(Boolean)
    ),
    disabledToolsByServer: normalizeMcpDisabledToolsByServer(deps.mcpDisabledToolsByServer),
    unavailableServerIds: new Set(host.resolveMcpUnavailableServers()),
    configuredServerIds: new Set(deps.mcpConfiguredServerNames ?? []),
    pinnedServerIds: resolvePinnedMcpServerIds(
      host.getTaskEnabledMcpServers(),
      deps.pinnedMcpToolNames ?? []
    ),
    wireToolNames: new Set(host.getToolDiagnostics().visibleToolNames),
    connectors: MCP_CONNECTOR_CATALOG,
    deferredBuiltins: host.getDeferredBuiltinTools(),
    failedServers: (deps.getMcpServerFailures?.() ?? []).map(({ server, error }) => ({
      server,
      error: redactSecretText(error)
    }))
  };
}

export function searchMcpToolsForTask(
  host: SendComposerHost,
  args: Record<string, unknown>
): string {
  const query = typeof args.query === "string" ? args.query.trim() : "";
  if (!query) {
    return JSON.stringify({
      success: false,
      code: "invalid_arguments",
      error: "query is required"
    });
  }
  const limit =
    typeof args.limit === "number" && Number.isFinite(args.limit)
      ? args.limit
      : SEARCH_MCP_TOOLS_DEFAULT_LIMIT;
  const state = buildMcpCapabilityState(host);
  const matches = searchMcpCapabilities(state, query, limit);
  const failed = listFailedMcpServers(state);
  return JSON.stringify({
    success: true,
    query,
    matches,
    ...(failed.length > 0
      ? {
          unavailableServers: failed,
          unavailableHint:
            "These configured servers failed to connect, so they have no tools. Tell the user the error and to check the Connectors page in the sidebar."
        }
      : {}),
    ...(matches.length === 0
      ? {
          hint: "No integration matched. Try the service name or a different action verb; if none fits, tell the user which integration is missing."
        }
      : {})
  });
}

/** The deferred builtin as admitted: read-only by its effect class, never promoted to the wire. */
function admittedBuiltin(tool: AdmittedTool): AdmittedTool {
  return { ...tool, readOnly: OBSERVE_ONLY_BUILTIN_TOOLS.has(tool.name) };
}

/**
 * Orchestrator rewrite: an admissible `call_mcp_tool` becomes the inner bridged
 * call with the same id. A call that names a deferred builtin directly is
 * admitted as itself. Undefined = not admissible → the handler answers.
 */
export function admitMcpCapabilityCall(
  host: McpCapabilityStateHost,
  call: ProviderToolCall
): CapabilityCallAdmission | undefined {
  if (call.function.name !== "call_mcp_tool") {
    const name = call.function.name;
    if (host.getToolDiagnostics().visibleToolNames.includes(name)) return undefined;
    const deferred = host.getDeferredBuiltinTools().find((tool) => tool.name === name);
    return deferred ? { call, tool: admittedBuiltin(deferred) } : undefined;
  }
  const args = parseNormalizedToolArguments(call.function.arguments ?? "", {
    toolName: "call_mcp_tool"
  });
  const verdict = resolveMcpCapabilityCall(buildMcpCapabilityState(host), args);
  if (verdict.kind !== "admit") return undefined;
  const { tool } = verdict.resolved;
  return {
    call: {
      ...call,
      function: { name: tool.name, arguments: verdict.argumentsJson }
    },
    tool: verdict.resolved.builtin ? admittedBuiltin(tool) : tool
  };
}

export async function callMcpToolForTask(
  host: SendComposerHost,
  args: Record<string, unknown>
): Promise<string> {
  const verdict = resolveMcpCapabilityCall(buildMcpCapabilityState(host), args);
  if (verdict.kind === "reject") return JSON.stringify(verdict.result);
  if (verdict.kind === "connect") return connectMcpConnectorForTask(host, verdict.connector);
  // Admissible but not rewritten: the caller has no admission step. Never run
  // the inner tool here — it would bypass its own permission identity.
  return JSON.stringify({
    success: false,
    code: "unavailable",
    hint: "Integration calls are not available in this context."
  });
}

/** The connector's title, subtitle and vendor are catalog data, shown as is. */
export function buildMcpConnectQuestion(connector: McpConnectorCatalogEntry): DisplayPhrase {
  return phrase("ask.mcp_connect.question", {
    title: connector.title,
    subtitle: connector.subtitle,
    vendor: connector.vendor
  });
}

/**
 * Never silent: the user approves in the GUI, then the host adds the connector
 * (OAuth starts in the background). No question channel or no host adder →
 * the model is told to ask the user to connect it under Connectors.
 */
export async function connectMcpConnectorForTask(
  host: SendComposerHost,
  connector: McpConnectorCatalogEntry
): Promise<string> {
  const ask = host.deps.parkUserInput;
  const connect = host.deps.connectMcpConnector;
  if (!ask || !connect) {
    return JSON.stringify({
      success: false,
      code: "needs_connection",
      name: connector.name,
      hint: `${connector.title} is not connected. Ask the user to connect it under Connectors.`
    });
  }
  const resolution = await ask({
    id: `mcp-connect-${connector.id}`,
    steps: [
      {
        id: "mcp-connect",
        kind: "choice",
        ...phrasedQuestion({
          question: buildMcpConnectQuestion(connector),
          options: [{ ...MCP_CONNECT_APPROVE_OPTION }, { ...MCP_CONNECT_DENY_OPTION }]
        }),
        allowFreeform: false
      }
    ]
  });
  const answer = resolution?.answers[0];
  const approved =
    answer?.optionId === MCP_CONNECT_APPROVE_OPTION.id ||
    (answer?.optionId === undefined &&
      answer?.answer === renderBasePhrase(MCP_CONNECT_APPROVE_OPTION.label));
  if (!approved) {
    return JSON.stringify({
      success: false,
      code: "connection_declined",
      name: connector.name,
      hint: `The user did not connect ${connector.title}. Continue without it and do not ask again this turn.`
    });
  }
  try {
    await connect(connector);
  } catch (error) {
    return JSON.stringify({
      success: false,
      code: "connection_failed",
      name: connector.name,
      error: unknownErrorMessage(error)
    });
  }
  return JSON.stringify({
    success: true,
    code: "connecting",
    name: connector.name,
    hint: `${connector.title} was added; the user signs in in the browser. Once signed in, call search_mcp_tools again to find its tools.`
  });
}
