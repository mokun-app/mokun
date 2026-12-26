import type { ProviderToolDefinition } from "../provider/openai-compatible-gateway.js";
import { buildFrozenWireToolSpecs } from "./wire-tool-specs.js";
import { latinEquivalentCutIndex, segmentSentences } from "../utils/text-segmentation.js";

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
