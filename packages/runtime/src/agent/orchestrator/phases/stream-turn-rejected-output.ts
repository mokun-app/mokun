/**
 * The provider refused the model's own output mid-stream (`isModelOutputRejection`):
 * a server that parses the generation (tool-call markup, schema-checked
 * arguments) found a repeated or unknown parameter, malformed markup, or
 * arguments that fail the schema.
 *
 * This is the malformed-tool-call class, detected by the server instead of by
 * Mokun's repair, so it spends the same budget as `handleMalformedToolJson`
 * (`MALFORMED_TOOL_JSON_BUDGET_KEY`). It does not get a recovery plane of its
 * own. The partial call is never salvaged. The server aborted it before
 * validating it, so running the part that streamed would silently narrow the
 * model's input. The turn is discarded and re-asked once per budget unit, and
 * an exhausted budget is a blocked soft-stop, never a run error.
 *
 * The rejection alone does not change the tool transport: it says the model
 * slipped, not that the native channel loses arguments, and dropping `tools`
 * costs a full re-prefill. The partial arguments still go through the
 * airlock's wire normalizer. Mangled-key evidence there (an order-enforcing
 * tool grammar) takes the existing evidence rung
 * (`adoptTextToolTransportOnArgumentOrderEvidence`).
 */

import type { ToolSurfaceStateHost } from "../host-tool-surface-state.js";
import { discardReason } from "../../turn/run/discard-reason.js";
import { normalizeWireArguments } from "../../airlock/wire-normalizer.js";
import {
  buildRejectedModelOutputRecoveryMode,
  calledToolNames
} from "../../turn/run/rejected-output-recovery-mode.js";
import { setStructuredRunControl, type RunControlHost } from "../run-controls.js";
import { rollbackTurnForRecovery } from "../turn-budget-rollback.js";
import { adoptTextToolTransportOnArgumentOrderEvidence } from "./stream-turn-gates-recovery.js";
import {
  MALFORMED_TOOL_JSON_BUDGET_KEY,
  MALFORMED_TOOL_JSON_RETRY_LIMIT
} from "./stream-turn-malformed-json.js";
import {
  retryDiscardedTurn,
  stopAfterExhaustedStreamRecovery,
  type StreamStopHost
} from "./stream-turn-gates-shared.js";
import type { OrchestratorHost, StreamTurnOutcome, TurnContext } from "./types.js";
import type { SubmitCountersHost } from "../host-submit-counters-state.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";

/** The provider's own diagnosis is evidence for the model, capped like other evidence lines. @provenance cap */
const PROVIDER_DIAGNOSIS_MAX_CHARS = 160;

/** Wire-normalizer notes over the partial arguments: evidence only, nothing executes. */
function partialArgumentNotes(
  host: Pick<OrchestratorHost, "acc"> & ToolSurfaceStateHost<"activeToolSnapshot">
): string[] {
  const notes: string[] = [];
  for (const call of host.acc.toolCalls) {
    const name = call.function.name.trim();
    if (!name || !call.function.arguments.trim()) continue;
    const schema = host.toolSurface.activeToolSnapshot?.toolSpecs.find(
      (spec) => spec.function.name === name
    )?.function.parameters;
    notes.push(...(normalizeWireArguments(call.function.arguments, schema)?.normalizations ?? []));
  }
  return notes;
}

export type RejectedModelOutputHost = StreamStopHost &
  RunControlHost &
  Parameters<typeof adoptTextToolTransportOnArgumentOrderEvidence>[0] &
  Pick<
    OrchestratorHost,
    "acc" | "discardVisibleAssistantTurn" | "loopGuard" | "recordRecovery" | "responseMode"
  > &
  ToolSurfaceStateHost<"activeToolSnapshot"> &
  SubmitCountersHost<"noteMalformedToolJson">;

export function retryRejectedModelOutput(
  host: RejectedModelOutputHost,
  tctx: TurnContext,
  error: unknown
): StreamTurnOutcome {
  const diagnosis = unknownErrorMessage(error).replace(/\s+/g, " ").trim();
  const tools = calledToolNames(host.acc.toolCalls);
  const named = tools.join(", ");
  const recovery = host.recordRecovery(
    {
      kind: "response_repair",
      subject: named || "model output",
      causeCode: "provider_rejected_model_output",
      budgetKey: MALFORMED_TOOL_JSON_BUDGET_KEY,
      cause: diagnosis || "the provider refused the model's output as invalid",
      remedy: "discard the refused output and re-ask for one valid tool call",
      scope: "submit"
    },
    MALFORMED_TOOL_JSON_RETRY_LIMIT
  );
  host.submitCounters.noteMalformedToolJson(recovery.attempt);
  if (!recovery.allowed) {
    host.discardVisibleAssistantTurn(undefined, { code: "malformed_tool_json" });
    return stopAfterExhaustedStreamRecovery(host, tctx, { cause: "tool_call_output" });
  }

  const transportChanged = adoptTextToolTransportOnArgumentOrderEvidence(
    host,
    partialArgumentNotes(host)
  );
  const mode = buildRejectedModelOutputRecoveryMode(tools, {
    answerAllowed: host.responseMode === "chat"
  });
  setStructuredRunControl(
    host,
    "malformed-tool-json",
    {
      kind: "recovery-mode",
      mode,
      // The diagnosis concerns the call whose header streamed. Without one it
      // could name a tool the model was never offered, so it is left out.
      ...(named && diagnosis
        ? { evidence: `Provider diagnosis: ${diagnosis.slice(0, PROVIDER_DIAGNOSIS_MAX_CHARS)}` }
        : {})
    },
    { oneShot: true }
  );
  const retry = retryDiscardedTurn(host, recovery, {
    reason: discardReason("discard.rejected_output", {
      ...(named ? { tools: named } : {}),
      ...(transportChanged ? { inband: "1" } : {})
    }),
    audit: { code: "malformed_tool_json" }
  });
  rollbackTurnForRecovery(tctx.loopCtx, retry);
  host.transitionTurn("assembling", "provider_model_output_retry");
  return retry;
}
