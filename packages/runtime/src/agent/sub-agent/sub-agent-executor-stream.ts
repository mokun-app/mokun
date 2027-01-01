import type {
  ProviderMessage,
  ProviderToolCall
} from "../../provider/openai-compatible-gateway.js";
import { resolveSamplingParams } from "../../models/sampling-policy.js";
import { isModelOutputRejection } from "../../provider/provider-error-classes.js";
import type { ProviderStreamError } from "../../provider/openai-error-mapping.js";
import { rewriteInboundToolCalls } from "../../skills/skill-tool-vocabulary-rewrite.js";
import { StreamAccumulator } from "../dialect/stream-accumulator.js";
import { dedupeToolCallsBySignature } from "../dialect/tool-call-signature.js";
import {
  resolveStructuredToolEnvelope,
  STRUCTURED_TOOL_ENVELOPE_RESPONSE_FORMAT
} from "../turn/tool-call/structured-tool-mode.js";
import { calledToolNames } from "../turn/run/rejected-output-recovery-mode.js";
import { collectToolCallIds, ensureUniqueToolCallIds } from "../turn/tool-call/tool-call-ids.js";
import {
  mergeProviderUsageReports,
  type ProviderUsageReport
} from "../turn/provider-limits/usage-ledger.js";
import { buildRejectedModelOutputNudge } from "./sub-agent-loop-guards.js";
import type { SubAgentRunSetup } from "./sub-agent-executor-turns.js";
import { waitOutTransportFailure } from "./sub-agent-transport-retry.js";
import type { SubAgentConfig, SubAgentEventHandler } from "./types.js";
import {
  spendRecovery,
  type RecoveryIncident,
  type RecoverySpender
} from "../turn/run/recovery-engine.js";
import { RECOVERY_BUDGETS } from "../turn/run/recovery-budgets.js";

const REJECTED_OUTPUT: RecoveryIncident = {
  kind: "response_repair",
  subject: "sub-agent model output",
  causeCode: "provider_rejected_model_output",
  cause: "the provider refused the model's output as invalid",
  remedy: "discard the refused output and re-ask for one valid tool call"
};

export interface StreamedTurn {
  acc: StreamAccumulator;
  turnUsage: ProviderUsageReport | undefined;
}

export interface ResolvedTurnCalls {
  toolCalls: ProviderToolCall[];
  content: string;
  assistantReasoningContent: string;
}

/**
 * Reports each call whose arguments grew with this chunk, so a consumer can
 * show a write before it runs (the parent's `content` event carries the same
 * partial calls). `reported` holds the argument length last reported per call.
 */
function reportStreamingCalls(
  acc: StreamAccumulator,
  reported: Map<string, number>,
  cwd: string | undefined,
  onEvent: SubAgentEventHandler
): void {
  for (const call of acc.toolCalls) {
    const toolName = call.function.name.trim();
    const length = call.function.arguments.length;
    if (!toolName || reported.get(call.id) === length) continue;
    reported.set(call.id, length);
    onEvent({
      kind: "tool_streaming",
      toolCallId: call.id,
      toolName,
      argumentsJson: call.function.arguments,
      ...(cwd ? { cwd } : {})
    });
  }
}

/** The provider's code for a refusal, else the error's class: never its message, which quotes the output. */
function rejectionClass(error: unknown): string {
  const { providerCode, providerType } = error as Partial<ProviderStreamError>;
  return providerCode ?? providerType ?? (error as Error).name;
}

/**
 * Streams one provider turn, asked again after a transient provider failure. A
 * refused model output is nudged into `messages` and answered with "retry" while
 * the run's malformed-call budget lasts, then with "exhausted".
 */
export async function streamSubAgentTurn(
  ...args: Parameters<typeof streamTurnOnce>
): ReturnType<typeof streamTurnOnce> {
  const [config, , , recovery] = args;
  for (;;) {
    try {
      return await streamTurnOnce(...args);
    } catch (error) {
      await waitOutTransportFailure(config, recovery, error);
    }
  }
}

async function streamTurnOnce(
  config: SubAgentConfig,
  setup: SubAgentRunSetup,
  request: { messages: ProviderMessage[]; maxTokens: number },
  recovery: RecoverySpender,
  onEvent?: SubAgentEventHandler
): Promise<StreamedTurn | "retry" | "exhausted"> {
  const { selectedModel, enableThinking, reasoningEffort, modelProfile } = setup;
  const { useStructuredToolMode, requestTools } = setup;
  const { messages, maxTokens } = request;
  const acc = new StreamAccumulator();
  let turnUsage: ProviderUsageReport | undefined;

  const stream = config.gateway.streamChatCompletion(
    {
      model: selectedModel,
      messages,
      max_tokens: maxTokens,
      enable_thinking: enableThinking,
      ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
      // Sub-agents always run tool/edit workloads — precise-coding sampling.
      ...(resolveSamplingParams({
        table: modelProfile.sampling,
        thinkingEnabled: enableThinking,
        turnKind: "precise"
      }) ?? {}),
      ...(useStructuredToolMode
        ? { response_format: STRUCTURED_TOOL_ENVELOPE_RESPONSE_FORMAT }
        : requestTools
          ? { tools: requestTools, tool_choice: "auto" as const }
          : {})
    },
    {
      // Host-reported usage only — booked under this agent by the parent.
      onProviderUsage: (usage) => {
        turnUsage = mergeProviderUsageReports(turnUsage, usage);
      }
    },
    config.abortSignal
  );

  const reported = new Map<string, number>();
  onEvent?.({ kind: "turn_started" });
  try {
    for await (const chunk of stream) {
      const before = acc.content.length + acc.reasoningContent.length;
      acc.append(chunk);
      if (!onEvent) continue;
      if (acc.content.length + acc.reasoningContent.length !== before) {
        onEvent({
          kind: "text_streaming",
          reasoning: acc.reasoningContent,
          // The structured envelope is JSON for the harness; its message arrives with the turn.
          content: useStructuredToolMode ? "" : acc.content
        });
      }
      reportStreamingCalls(acc, reported, config.cwd, onEvent);
    }
  } catch (error) {
    // The provider refused the model's own output (the main loop's
    // `retryRejectedModelOutput`): drop the partial turn, never run the
    // part of a call that streamed, and re-ask on a small budget.
    if (config.abortSignal?.aborted || !isModelOutputRejection(error)) throw error;
    const budget = RECOVERY_BUDGETS.subAgentMalformedCall;
    const decision = spendRecovery(recovery, budget, {
      ...REJECTED_OUTPUT,
      cause: `${REJECTED_OUTPUT.cause} (${rejectionClass(error)})`
    });
    config.recordRecovery?.(decision);
    if (!decision.allowed) return "exhausted";
    messages.push(
      buildRejectedModelOutputNudge(calledToolNames(acc.toolCalls), setup.servingClass)
    );
    return "retry";
  }
  return { acc, turnUsage };
}

/**
 * Resolves tool calls: try JSON-format first, then fall back to XML-format
 * tool calls emitted by some local models (e.g. Qwen variants). The XML
 * fallback strips the blocks from acc.content in-place, so content must
 * be captured *after* extractXmlToolCalls() runs. ReAct `[tools]` blocks
 * are the same failure class and are promoted next.
 */
export function resolveTurnToolCalls(
  acc: StreamAccumulator,
  messages: ProviderMessage[],
  setup: SubAgentRunSetup,
  turn: number
): ResolvedTurnCalls {
  const { useStructuredToolMode, requestTools } = setup;
  let toolCalls = acc.filterValidToolCalls();
  if (toolCalls.length === 0) {
    const xmlCalls = dedupeToolCallsBySignature(acc.extractXmlToolCalls());
    if (xmlCalls.length > 0) {
      toolCalls = xmlCalls;
    }
  }
  if (toolCalls.length === 0) {
    const reactCalls = dedupeToolCallsBySignature(acc.extractReactTextToolCalls());
    if (reactCalls.length > 0) {
      toolCalls = reactCalls;
    }
  }

  let content = acc.content;
  let assistantReasoningContent = acc.reasoningContent;
  if (useStructuredToolMode && toolCalls.length === 0) {
    const structuredSource = acc.content.trim().length > 0 ? acc.content : acc.reasoningContent;
    const structuredFromReasoning =
      acc.content.trim().length === 0 && acc.reasoningContent.trim().length > 0;
    const structured = resolveStructuredToolEnvelope(structuredSource, turn);
    toolCalls = dedupeToolCallsBySignature(structured.toolCalls);
    if (toolCalls.length > 0) {
      content = "";
    } else if (structured.structuredFinalMessage) {
      content = structured.structuredFinalMessage;
    }
    if (structuredFromReasoning) {
      assistantReasoningContent = structured.structuredReasoning ?? "";
    }
  }

  toolCalls = ensureUniqueToolCallIds(toolCalls, collectToolCallIds(messages));
  toolCalls = rewriteInboundToolCalls(toolCalls, {
    ...(requestTools ? { availableToolNames: requestTools.map((tool) => tool.function.name) } : {})
  });
  toolCalls = dedupeToolCallsBySignature(toolCalls);
  return { toolCalls, content, assistantReasoningContent };
}
