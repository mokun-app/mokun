import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { buildFrozenWireToolSpecs } from "../../agent/wire-tool-specs.js";
import { latinEquivalentCutIndex, segmentSentences } from "../../utils/text-segmentation.js";
import { toolIcons } from "./tool-icons.js";
/**
 * MCP task tools. `enable_mcp_server` loads a SMALL server's schemas onto the
 * wire; `search_mcp_tools` + `call_mcp_tool` reach any server's tools (and
 * connectors not yet connected) without ever changing the tool block, and
 * `run_mcp_script` chains several of those calls in one sandboxed program. Which
 * route a server takes is `resolveMcpServerRoute` (`mcp-tool-policy.ts`).
 * Search/call descriptions must not name `enable_mcp_server` or `run_mcp_script`:
 * they are offered with no MCP configured, where both are absent.
 */
export const MCP_TASK_TOOLS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "enable_mcp_server",
      description:
        "Load a small MCP server's tool schemas into the current task (the MCP catalog marks it loadable). " +
        "Do not run `smithery mcp add` or `npx @smithery/cli` — connect the server in Mokun's Connectors catalog, then call this. " +
        "Calls after loading are `mcp_<server>_<tool>` (not `mcp__server__tool`). " +
        "Large servers are not loaded: reach them with `search_mcp_tools` then `call_mcp_tool`. " +
        "Pinned or already-loaded servers do not need this. A server switched off on the Connectors page in the sidebar: ask the user to enable it.",
      parameters: {
        type: "object",
        properties: {
          server: {
            type: "string",
            description:
              "MCP server id exactly as shown in the MCP catalog (the segment after mcp_)."
          },
          reason: {
            type: "string",
            description: "Short reason this server is needed for the current step."
          }
        },
        required: ["server"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "search_mcp_tools",
      description:
        "Find integration tools (MCP servers and connectors such as GitHub, Linear, Notion, Slack) by keywords. " +
        "Returns ranked matches: `name` (server/tool), description, `inputSchema`, `schemaDigest`, read-only hint, `status` (ready | needs_connection | needs_auth | unavailable) and a `hint` saying how to call it. " +
        "Use it before saying an integration is unavailable; try 2–3 keyword variants. " +
        "Then call a ready match with `call_mcp_tool`, or follow its hint.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: 'Keywords for the action or service, e.g. "create issue linear".'
          },
          limit: {
            type: "integer",
            minimum: 1,
            maximum: 12,
            description: "Max matches (default 6)."
          }
        },
        required: ["query"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "call_mcp_tool",
      description:
        "Run an integration tool found with `search_mcp_tools`: pass its exact `name` and `arguments` matching its `inputSchema`. " +
        "Permissions and results are those of the tool itself. " +
        "A connector with status needs_connection: pass its name alone and Mokun asks the user to connect it (browser sign-in). " +
        "Error results carry a `code` (unknown_tool, invalid_arguments, schema_changed, needs_auth, unavailable) and a `hint` — follow it.",
      parameters: {
        type: "object",
        properties: {
          name: {
            type: "string",
            description: 'Exact match name from search_mcp_tools, e.g. "linear/create_issue".'
          },
          arguments: {
            type: "object",
            additionalProperties: true,
            description: "Tool arguments matching that match's inputSchema."
          },
          schemaDigest: {
            type: "string",
            description: "The match's schemaDigest, copied unchanged."
          }
        },
        required: ["name"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "run_mcp_script",
      description:
        "Run a short JavaScript program that chains integration tools found with `search_mcp_tools`, in a sandbox: only what it returns and logs comes back, not every intermediate result. " +
        "Use it for several dependent calls, loops over results, or large results you only need a part of; for one or two calls use `call_mcp_tool`. " +
        "Inside, `await mcp.call(name, args)` takes a match's exact `name` and arguments matching its `inputSchema`; a JSON result arrives parsed, text as a string, and a failed call throws an Error with `message` and `code`. " +
        "`console.log` lines are returned too. There is no network, file access, `require`, `eval` or timer; each call is permission-checked like `call_mcp_tool`. " +
        "`return` the small value you need (counts, ids, a summary), not raw lists.",
      parameters: {
        type: "object",
        properties: {
          code: {
            type: "string",
            description:
              'The body of an async function, e.g. const issues = await mcp.call("tracker/list_issues", { state: "open" }); return issues.length;'
          }
        },
        required: ["code"]
      }
    }
  }
];

export const MCP_TASK_TOOLS_ICONS = toolIcons({
  mcp: ["enable_mcp_server", "search_mcp_tools", "call_mcp_tool", "run_mcp_script"]
});

/**
 * The purpose a switched-off tool is announced with: the first sentence of its
 * own description, cut to a short clause — enough for the model to see that
 * `browser` is the pane the user watches, not another page checker.
 * @provenance design
 */
const DEFERRED_PURPOSE_MAX = 90;

function deferredPurpose(description: string | undefined): string {
  const first = (segmentSentences(description ?? "")[0] ?? "").trim().replace(/[.:]$/u, "");
  const cut = latinEquivalentCutIndex(first, DEFERRED_PURPOSE_MAX);
  return cut >= first.length ? first : `${first.slice(0, cut).trimEnd()}…`;
}

/**
 * A session that keeps builtins off the wire (a surface's default long tail,
 * or what the user switched off in chat) names them on `search_mcp_tools`,
 * each with its purpose, so the model knows they exist and what for. The list
 * is the session's latched one: the tool block never changes mid-session, and
 * a session with nothing deferred keeps the plain bytes.
 */
export function withDeferredToolNotice<T extends ProviderToolDefinition>(
  tools: T[],
  deferredNames: readonly string[] | undefined,
  chatSurface: boolean
): Array<T | ProviderToolDefinition> {
  if (!deferredNames || deferredNames.length === 0) return tools;
  // The purpose comes from the card the model would get on this surface's wire
  // (compacted, overlays), never from the raw definition that may name tools
  // the surface does not offer.
  const byName = new Map(
    buildFrozenWireToolSpecs(tools, { intentTracing: false, chatSurface }).map((tool) => [
      tool.function.name,
      tool
    ])
  );
  const listed = deferredNames
    .map((name) => {
      const purpose = deferredPurpose(byName.get(name)?.function.description);
      return purpose ? `\`${name}\` (${purpose})` : `\`${name}\``;
    })
    .join("; ");
  const notice =
    ` Mokun tools kept off the tool list until needed are found here too: ${listed}.` +
    " Run one with `call_mcp_tool` (pass its bare name and arguments matching inputSchema)." +
    " Prefer them over rebuilding their output with code in the shell.";
  return tools.map((tool) =>
    tool.function.name === "search_mcp_tools"
      ? {
          ...tool,
          function: {
            ...tool.function,
            description: `${tool.function.description ?? ""}${notice}`
          }
        }
      : tool
  );
}
