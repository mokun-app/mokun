import { buildStructuredToolModeInstruction } from "../../turn/tool-call/structured-tool-mode.js";
import { preferredDialect } from "../../dialect/dialect-registry.js";
import type { Dialect } from "../../dialect/dialect-types.js";
import { getServingModelDescriptor } from "../../../models/serving-model-registry.js";
import type { ServingCapabilityIdentity } from "../../../models/request-context-identity.js";
import { openAiChatToolsRequireReasoningNone } from "../../../provider/openai-chat-wire.js";
import { modelWireFamilyId } from "../../../models/model-identity.js";
import { isWriteCompletionCall } from "../../turn/write/write-completion-policy.js";
import type { RecoveryEvent } from "../recovery/recovery-engine.js";
import { type TurnDiscardAudit } from "../chat-draft-presentation.js";
import { discardReason } from "../../turn/run/discard-reason.js";
import type { OrchestratorHost, StreamTurnOutcome, TurnContext } from "./types.js";
import type { DialectHost } from "../host-dialect-state.js";
import type { ToolSurfaceStateHost } from "../host-tool-surface-state.js";
import type { SubmitCountersHost } from "../host-submit-counters-state.js";
import {
  retryDiscardedTurn,
  stopAfterExhaustedStreamRecovery,
  type StreamStopHost,
  type StreamTurnGateHelpers,
  type StreamTurnGateMutableState
} from "./stream-turn-gates-shared.js";

export const MALFORMED_TOOL_JSON_RETRY_LIMIT = 4;

/**
 * One budget for the class "the model's tool call did not survive", whether
 * Mokun's repair or the provider's own parser found it
 * (`stream-turn-rejected-output.ts`), so alternating between the two cannot loop.
 */
export const MALFORMED_TOOL_JSON_BUDGET_KEY = "malformed_tool_json";

/**
 * The in-band dialect for this serving identity: the syntax the served chat
 * template teaches when the server exposes it, else the model family's.
 */
export function resolveInbandDialect(
  modelId: string,
  identity: ServingCapabilityIdentity | undefined
): Dialect {
  const descriptor = getServingModelDescriptor(identity?.endpointUrl, modelId);
  return preferredDialect(modelId, descriptor?.toolCallDialect?.value);
}

export type MalformedToolJsonHost = StreamStopHost &
  Pick<OrchestratorHost, "acc" | "discardVisibleAssistantTurn" | "loopGuard" | "recordRecovery"> &
  ToolSurfaceStateHost<"activeToolSnapshot" | "servingIdentity"> &
  SubmitCountersHost<"malformedToolJsonStrikes" | "noteMalformedToolJson"> &
  DialectHost<
    "inbandDialectActive" | "structuredToolFallbackActive" | "adoptInband" | "adoptStructuredTools"
  >;

/** True when the turn attempted tool calls and none survived repair. */
function turnHasUnrepairedToolCall(
  host: Pick<OrchestratorHost, "acc">,
  state: StreamTurnGateMutableState
): boolean {
  // An attempted call that did not survive repair is never delivered as an
  // answer — with or without prose around it, native or in-band (the in-band
  // scanner books unparseable blocks into `acc.toolCalls`). With prose, only a
  // call no repair can fix counts: a valid call consumed upstream or an
  // empty provider delta is not a failed attempt.
  const attempted =
    state.content.trim().length === 0
      ? host.acc.toolCalls.length > 0
      : host.acc.failedToolCallAttempts().length > 0;
  if (!(state.toolCalls.length === 0 && attempted)) {
    return false;
  }
  // Truncated write args are write-completion's job (commit parseable / salvage /
  // budget identical dumps). Dialect retry of the same oversized JSON is the stall.
  return !(host.acc.isTruncated && host.acc.toolCalls.some(isWriteCompletionCall));
}

/** The discard audit of a malformed call, with the call itself for the trace. */
function malformedCallAudit(host: Pick<OrchestratorHost, "acc">): TurnDiscardAudit {
  const attempt = host.acc.failedToolCallAttempts()[0] ?? host.acc.toolCalls[0];
  const call =
    host.acc.bookedMalformed.values().next().value ??
    (attempt ? `${attempt.function.name || "(no name)"} ${attempt.function.arguments}` : "");
  return { code: "malformed_tool_json", ...(call.trim() ? { malformedCall: call } : {}) };
}

/** First rung: the in-band tool dialect (no `tools` on the wire). */
function retryWithInbandDialect(
  host: MalformedToolJsonHost,
  tctx: TurnContext,
  recovery: RecoveryEvent,
  failedNames: string
): StreamTurnOutcome | null {
  // GPT-5.* native function tools (Responses) — in-band XML is a local-model
  // dialect. Activating it dumps Harmony/`<invoke>` into the visible channel.
  const offeredSpecs = host.toolSurface.activeToolSnapshot?.toolSpecs ?? [];
  const skipInband = openAiChatToolsRequireReasoningNone(
    modelWireFamilyId(tctx.selectedModel, host.toolSurface.servingIdentity?.endpointUrl)
  );
  if (
    !skipInband &&
    !host.dialect.inbandDialectActive &&
    !host.dialect.structuredToolFallbackActive &&
    offeredSpecs.length > 0
  ) {
    host.dialect.adoptInband(
      resolveInbandDialect(tctx.selectedModel, host.toolSurface.servingIdentity)
    );
    return retryDiscardedTurn(host, recovery, {
      reason: discardReason(
        "discard.malformed_inband",
        failedNames ? { tools: failedNames } : undefined
      ),
      audit: malformedCallAudit(host)
    });
  }
  return null;
}

/** Second rung: grammar-constrained structured tool output. */
function retryWithStructuredToolOutput(
  host: MalformedToolJsonHost,
  tctx: TurnContext,
  recovery: RecoveryEvent,
  failedNames: string
): StreamTurnOutcome | null {
  const offeredSpecs = host.toolSurface.activeToolSnapshot?.toolSpecs ?? [];
  const structuredEscalationStrikes = tctx.modelProfile.preferStructuredToolCalls ? 2 : 3;
  if (
    !host.dialect.structuredToolFallbackActive &&
    host.submitCounters.malformedToolJsonStrikes >= structuredEscalationStrikes &&
    tctx.modelProfile.supportsStructuredOutput &&
    offeredSpecs.length > 0
  ) {
    host.dialect.adoptStructuredTools(
      offeredSpecs.map((spec) => spec.function.name).join("\u0000")
    );
    host.history.addSystemNoticeOnce(buildStructuredToolModeInstruction(offeredSpecs, "reactive"));
    return retryDiscardedTurn(host, recovery, {
      reason: discardReason(
        "discard.malformed_structured",
        failedNames ? { tools: failedNames } : undefined
      ),
      audit: malformedCallAudit(host)
    });
  }
  return null;
}

/**
 * The array-typed parameters of a tool's offered schema whose identifier
 * extends the repeated one (`url` → `urls`): only such a sibling is the
 * several-values form of that parameter; any other array means something else.
 */
function arrayParameterNames(
  specs: readonly { function: { name: string; parameters?: unknown } }[],
  tool: string,
  repeated: string
): string[] {
  const properties = (
    specs.find((spec) => spec.function.name === tool)?.function.parameters as
      { properties?: Record<string, { type?: unknown }> } | undefined
  )?.properties;
  return Object.entries(properties ?? {})
    .filter(
      ([name, schema]) =>
        name !== repeated &&
        name.startsWith(repeated) &&
        (Array.isArray(schema?.type) ? schema.type.includes("array") : schema?.type === "array")
    )
    .map(([name]) => name);
}

/** The repair hint: the recorded defect when the dialect knows it, else a transport-true generic. */
function malformedToolCallHint(
  host: Pick<OrchestratorHost, "acc"> &
    ToolSurfaceStateHost<"activeToolSnapshot"> &
    DialectHost<"inbandDialectActive">,
  failedNames: string
): string {
  const defect = host.acc.inbandDefects[0];
  if (defect) {
    const others = arrayParameterNames(
      host.toolSurface.activeToolSnapshot?.toolSpecs ?? [],
      defect.tool,
      defect.parameter
    );
    const arrays =
      others.length > 0
        ? ` To pass several values, use the array parameter ${others.map((name) => `\`${name}\``).join(", ")}.`
        : "";
    return `The ${defect.tool} call repeated the parameter \`${defect.parameter}\`, which takes a single value, so it was not run.${arrays} Independent calls go in separate call blocks, one per call. Re-issue the call with every parameter written once.`;
  }
  if (host.dialect.inbandDialectActive) {
    return `${failedNames ? `Tool call(s) for ${failedNames}` : "A tool call"} could not be parsed. Write each call as one complete block in the call syntax, with every parameter once, then re-call the tool.`;
  }
  return `${failedNames ? `Tool call(s) for ${failedNames}` : "A tool call"} had malformed JSON that could not be repaired. Ensure valid JSON: no trailing commas, all quotes/brackets closed, then re-call the tool with valid arguments.`;
}

/** Last rung: re-ask in plain text with the repair hint. */
function retryMalformedToolJsonAsText(
  host: Pick<OrchestratorHost, "acc" | "discardVisibleAssistantTurn" | "loopGuard"> &
    ToolSurfaceStateHost<"activeToolSnapshot"> &
    DialectHost<"inbandDialectActive">,
  helpers: StreamTurnGateHelpers,
  recovery: RecoveryEvent,
  failedNames: string
): StreamTurnOutcome {
  helpers.setStreamRetryText("malformed-tool-json", malformedToolCallHint(host, failedNames), {
    oneShot: true
  });
  return retryDiscardedTurn(host, recovery, {
    reason: discardReason(
      "discard.malformed_retry",
      failedNames ? { tools: failedNames } : undefined
    ),
    audit: malformedCallAudit(host)
  });
}

export function handleMalformedToolJson(
  host: MalformedToolJsonHost,
  tctx: TurnContext,
  state: StreamTurnGateMutableState,
  helpers: StreamTurnGateHelpers
): StreamTurnOutcome | null {
  if (!turnHasUnrepairedToolCall(host, state)) return null;
  const malformedRecovery = host.recordRecovery(
    {
      kind: "response_repair",
      subject: host.acc.toolCalls.map((call) => call.function.name).join(", "),
      causeCode: "malformed_tool_json",
      budgetKey: MALFORMED_TOOL_JSON_BUDGET_KEY,
      cause: "model-emitted tool arguments could not be repaired as JSON",
      remedy:
        "retry in the model's in-band call syntax, then grammar-constrained structured output, then a repair hint in plain text",
      scope: "submit"
    },
    MALFORMED_TOOL_JSON_RETRY_LIMIT
  );
  host.submitCounters.noteMalformedToolJson(malformedRecovery.attempt);
  const failedNames = host.acc.toolCalls
    .map((tc) => tc.function.name)
    .filter((n) => n)
    .join(", ");
  if (!malformedRecovery.allowed) {
    return stopAfterExhaustedStreamRecovery(host, tctx, { cause: "tool_call_json" });
  }
  return (
    retryWithInbandDialect(host, tctx, malformedRecovery, failedNames) ??
    retryWithStructuredToolOutput(host, tctx, malformedRecovery, failedNames) ??
    retryMalformedToolJsonAsText(host, helpers, malformedRecovery, failedNames)
  );
}
