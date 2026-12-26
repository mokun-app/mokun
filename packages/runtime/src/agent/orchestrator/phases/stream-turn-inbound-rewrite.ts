/**
 * The turn's inbound tool-call rewrite (foreign names/args → offered Mokun
 * schemas, ids unique for the conversation). The trace keeps what the model
 * actually wrote for every call the rewrite changed — the wire and history
 * carry only the rewritten call.
 */
import type { ToolSurfaceStateHost } from "../host-tool-surface-state.js";
import { rewriteInboundToolCalls } from "../../../skills/skill-tool-vocabulary-rewrite.js";
import { collectToolCallIds, ensureUniqueToolCallIds } from "../../turn/tool-call/tool-call-ids.js";
import type { OrchestratorHost } from "./types.js";

export function rewriteInboundTurnToolCalls<
  T extends { id: string; function: { name: string; arguments: string } }
>(
  host: Pick<OrchestratorHost, "traceRecorder" | "history"> &
    ToolSurfaceStateHost<"activeToolSnapshot">,
  calls: T[]
): T[] {
  return rewriteInboundToolCalls(
    ensureUniqueToolCallIds(calls, collectToolCallIds(host.history.getHistory())),
    {
      ...(host.toolSurface.activeToolSnapshot
        ? {
            availableToolNames: host.toolSurface.activeToolSnapshot.toolSpecs.map(
              (tool) => tool.function.name
            )
          }
        : {})
    },
    (original) => host.traceRecorder?.noteModelToolCall(original.id, original.function)
  );
}
