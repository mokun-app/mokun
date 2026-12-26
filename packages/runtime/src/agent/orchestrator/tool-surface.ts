/**
 * Tool registry refresh, context-aware reranking, and narrated-tool detection.
 */

import { stripQuotedText } from "../assistant-self-intent.js";
import type { ToolDescriptor } from "../sub-agent.js";
import { toRegisteredTool } from "../tool-registry.js";
import type { OrchestratorHost } from "./phases/types.js";
import type { ToolSurfaceStateHost } from "./host-tool-surface-state.js";
import { messageContentText } from "../../provider/openai-provider-types.js";
import { setStructuredRunControl } from "./run-controls.js";
import type { RecoveryEvent } from "./recovery/recovery-engine.js";
import type { RunControlHost } from "./run-controls.js";

/** Max tool-rerank recoveries per submit — see orchestrator.ts comment. */
export const MAX_TOOL_RERANK_RECOVERIES = 4; // @provenance cap

export function toolSchemaFingerprint(
  tools: Array<{ name: string; description?: string; parameters?: Record<string, unknown> }>
): string {
  return JSON.stringify(
    tools
      .map((tool) => ({
        name: tool.name,
        description: tool.description ?? "",
        parameters: tool.parameters ?? null
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
  );
}

export type ToolSurfaceHost = RunControlHost &
  Pick<
    OrchestratorHost,
    "history" | "recoveryCount" | "recordRecovery" | "refreshToolsForContext" | "registry"
  > &
  ToolSurfaceStateHost<
    "subAgentTools" | "invalidateToolSpecs" | "setSubAgentTools" | "toolSpecsVersion"
  > & {
    subAgentHandler: OrchestratorHost["subAgentHandler"] & {
      updateSubAgentTools(tools: ToolDescriptor[]): void;
    };
  };

/**
 * Exact identifiers of known-but-unregistered tools in the model's own words
 * (quotes and code stripped). Tool names are the same in every language, so
 * no first-person phrasing is required, so "je vais utiliser web_collect" and
 * "web_collect を使います" match alike.
 * Callers spend a finite refresh budget; a mention in a negation costs at most
 * one widened surface.
 */
export function narratedUnregisteredTools(
  host: ToolSurfaceStateHost<"subAgentTools"> & Pick<OrchestratorHost, "registry">,
  text: string
): string[] {
  if (!text || !host.toolSurface.subAgentTools?.length) return [];
  const known = new Set(host.toolSurface.subAgentTools.map((tool) => tool.name));
  const missing = new Set<string>();

  for (const token of stripQuotedText(text).match(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/gi) ?? []) {
    const name = token.toLowerCase();
    if (known.has(name) && !host.registry.has(name)) missing.add(name);
  }

  return [...missing];
}

export function setRefreshToolsForContext(
  host: ToolSurfaceHost,
  callback: (input: { query: string; reason: string }) => Promise<boolean>
): void {
  host.refreshToolsForContext = callback;
}

export async function maybeRefreshToolsForContext(
  host: ToolSurfaceHost,
  reason: string,
  extraContext = ""
): Promise<RecoveryEvent | null> {
  if (!host.refreshToolsForContext) return null;
  // Gate WITHOUT charging: the attempt is booked only once the refresh
  // actually succeeded. Charging first burned a slot whenever the rerank
  // returned false or threw — a failed refresh spent budget it never used.
  if (host.recoveryCount("tool_refresh_global", "submit") >= MAX_TOOL_RERANK_RECOVERIES) {
    return null;
  }
  const recent = host.history
    .getHistory()
    .slice(-12)
    .map((m) => messageContentText(m.content))
    .join("\n");
  const query = `${recent}\n${extraContext}`.trim();
  let refreshed: boolean;
  try {
    refreshed = await host.refreshToolsForContext({ query, reason });
  } catch (error) {
    // Fail safe: no refresh means the caller's non-refresh path decides —
    // and this failed attempt costs nothing.
    console.warn(`[tool-surface] tool refresh for ${reason} failed.`, error);
    return null;
  }
  if (!refreshed) return null;
  const recovery = host.recordRecovery(
    {
      kind: "tool_refresh",
      subject: reason,
      causeCode: "tool_surface_missing",
      budgetKey: "tool_refresh_global",
      cause: `the current tool snapshot did not cover ${reason}`,
      remedy: "refresh and freeze a widened tool surface",
      scope: "submit"
    },
    MAX_TOOL_RERANK_RECOVERIES
  );
  if (!recovery.allowed) return null;
  // Structured recovery control (no free-form `[SYSTEM: …]` prose). Name only
  // loaders actually on this surface: `enable_mcp_server` is
  // absent whenever no MCP server is configured.
  const loaders = ["enable_mcp_server"].filter((name) => host.registry.has(name));
  setStructuredRunControl(
    host,
    "tool-refresh",
    {
      kind: "advisory",
      family: "recovery",
      summary: `Mokun refreshed the tool set for the current task (${reason}).`,
      requiredNextAction:
        loaders.length > 0
          ? `retry with a tool on this request, or call ${loaders.map((n) => `\`${n}\``).join(" / ")} to load a deferred family`
          : "retry with a tool on this request",
      exitCondition: "the next tool call names a tool offered on this request"
    },
    { oneShot: true }
  );
  return recovery;
}

export function replaceTools(
  host: ToolSurfaceHost,
  tools: Array<{
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
    execute: (args: string) => Promise<string>;
    readOnly?: boolean;
  }>,
  subAgentTools: Array<{
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
    execute: (args: string) => Promise<string>;
  }>
): boolean {
  if (!subAgentTools || subAgentTools.length === 0) {
    throw new Error(
      "replaceTools: subAgentTools is required and must not be empty. The caller must provide the correct sub-agent tools."
    );
  }
  const schemasChanged =
    toolSchemaFingerprint(host.registry.all()) !== toolSchemaFingerprint(tools) ||
    toolSchemaFingerprint(host.toolSurface.subAgentTools ?? []) !==
      toolSchemaFingerprint(subAgentTools);
  // Same schema *set* (fingerprint is name-sorted) must be a no-op: re-registering
  // in a reshuffled order still changes the wire tool block (order-sensitive
  // bytes at the FRONT of the prefix) and a version bump drops run-frozen specs.
  // A follow-up submit that only pin-reorders an identical surface would kill
  // the whole KV cache for nothing.
  if (!schemasChanged) return false;
  host.registry.clear();
  for (const t of tools) host.registry.register(toRegisteredTool(t));
  host.toolSurface.setSubAgentTools(subAgentTools);
  host.subAgentHandler.updateSubAgentTools(subAgentTools);
  host.toolSurface.invalidateToolSpecs();
  return true;
}
