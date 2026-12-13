/**
 * Capability-call admission — the one unwrap point for wrapper tools whose
 * real effect is ANOTHER tool (today: `call_mcp_tool` → `mcp_<server>_<tool>`
 * or a switched-off chat builtin), and the one point where a call naming a
 * deferred tool directly is admitted as itself.
 *
 * The wrapper call stays in model history exactly as the model wrote it (the
 * assistant message is committed before execution); only the EXECUTED call is
 * rewritten, keeping its id so the tool result pairs with the original call.
 * Because the rewrite happens before the guard spine, every plane keyed on the
 * tool name — PreToolUse hooks, policy guards, plan mode, the permission
 * dialog and always-allow list, airlock, result budget, labels, post-effects —
 * sees the inner tool exactly as a native call. Parent loop and sub-agent
 * runner both admit through here (same shape as the `forkSkillCall` rewrite).
 *
 * The admitted tool is NOT on the wire: it runs through a per-batch overlay of
 * the registry and request snapshot, so the served tool block never changes.
 */

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { ToolRegistry, toRegisteredTool } from "../tool-registry.js";
import type { ToolRequestSnapshot } from "./tool-snapshot.js";

/** An executable the wrapper resolved to; same shape as a bridged MCP tool. */
export interface AdmittedTool {
  name: string;
  description?: string;
  parameters?: Record<string, unknown>;
  readOnly?: boolean;
  execute: (args: string) => Promise<string>;
}

export interface CapabilityCallAdmission {
  /** The inner call — same id as the wrapper call. */
  call: ProviderToolCall;
  tool: AdmittedTool;
}

export type ResolveCapabilityCall = (call: ProviderToolCall) => CapabilityCallAdmission | undefined;

/**
 * Rewrite every admissible wrapper call in a batch; others pass through
 * untouched. Only a wrapper that was itself OFFERED this request is unwrapped
 * (`isOffered`): a client profile without it (the phone companion) cannot
 * reach inner tools by naming the wrapper. A direct admission (the resolver
 * returns the call unchanged) needs no wrapper: the resolver only admits a
 * tool of this conversation's own pool that is deferred off the wire.
 */
export function admitCapabilityCalls(
  calls: readonly ProviderToolCall[],
  resolve: ResolveCapabilityCall | undefined,
  isOffered: (toolName: string) => boolean
): { calls: ProviderToolCall[]; admitted: Map<string, AdmittedTool> } {
  const admitted = new Map<string, AdmittedTool>();
  if (!resolve) return { calls: [...calls], admitted };
  const rewritten = calls.map((call) => {
    const admission = resolve(call);
    if (!admission) return call;
    const direct = admission.call.function.name === call.function.name;
    if (!direct && !isOffered(call.function.name)) return call;
    admitted.set(admission.call.function.name, admission.tool);
    return admission.call;
  });
  return { calls: rewritten, admitted };
}

/**
 * Registry + snapshot for executing one batch: the live ones, plus the
 * admitted tools. Nothing admitted → the live objects themselves.
 */
export function overlayAdmittedTools(
  registry: ToolRegistry,
  snapshot: ToolRequestSnapshot | undefined,
  admitted: ReadonlyMap<string, AdmittedTool>
): { registry: ToolRegistry; snapshot: ToolRequestSnapshot | undefined } {
  if (admitted.size === 0) return { registry, snapshot };
  const overlay = new ToolRegistry();
  for (const tool of registry.all()) overlay.register(tool);
  for (const tool of admitted.values()) {
    if (!registry.has(tool.name)) overlay.register(toRegisteredTool(tool));
  }
  return {
    registry: overlay,
    snapshot: snapshot
      ? {
          ...snapshot,
          executableToolNames: new Set([...snapshot.executableToolNames, ...admitted.keys()])
        }
      : snapshot
  };
}
