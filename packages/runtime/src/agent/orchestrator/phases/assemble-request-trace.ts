/**
 * Trace rows of one assembled request: the `context` row and prefix-drift
 * attribution.
 */

import type {
  ProviderMessage,
  ProviderToolDefinition
} from "../../../provider/openai-compatible-gateway.js";
import type { ModelRuntimeProfile } from "../../../models/model-runtime-profile.js";
import type { resolveSamplingParams } from "../../../models/sampling-policy.js";
import { hashReplayValue } from "../../../replay/trace-recorder.js";
import { measurePrefixReuse, type RequestView } from "../prefix-reuse.js";
import type { AssembleContextBudgetResult } from "./assemble-request-context-budget.js";
import type { OrchestratorHost, TurnContext } from "./types.js";
import type { SubmitInputHost } from "../host-submit-input-state.js";

export type TraceHost = Pick<
  OrchestratorHost,
  "activeRunControls" | "systemPrompt" | "traceRecorder"
> &
  SubmitInputHost<"traceAttachments" | "traceSubmitId">;

function serializableModelProfile(profile: ModelRuntimeProfile): Record<string, unknown> {
  const { idPattern: _idPattern, ...serializable } = profile;
  return serializable;
}

function requestBytesOf(c: AssembleContextBudgetResult["transportComponents"]) {
  return {
    system: c.systemBytes,
    history: c.historyTextBytes,
    toolSchema: c.toolSchemaBytes,
    toolCalls: c.toolCallArgumentBytes,
    toolResults: c.toolResultBytes,
    reasoning: c.reasoningContentBytes,
    images: c.imageBytes,
    providerExtensions: c.providerExtensionBytes
  };
}

/** The `context` trace row: sampling, prompt layer hashes and attachments. */
export function recordContextTrace(
  host: TraceHost,
  input: {
    selectedModel: string;
    modelProfile: ModelRuntimeProfile;
    samplingParams: ReturnType<typeof resolveSamplingParams>;
    completionMaxTokens: number;
    effectiveThinking: boolean;
    transportBodyBytes: number;
    transportComponents: AssembleContextBudgetResult["transportComponents"];
    samplingTurnKind: string;
    chatSeed: number | undefined;
    requestMessages: ProviderMessage[];
    toolSpecs: ProviderToolDefinition[] | undefined;
  }
): void {
  const { requestMessages, toolSpecs, chatSeed } = input;
  host.traceRecorder?.record({
    type: "context",
    submitId: host.submitInput.traceSubmitId,
    model: input.selectedModel,
    modelProfile: serializableModelProfile(input.modelProfile),
    sampling: {
      ...(input.samplingParams ?? {}),
      max_tokens: input.completionMaxTokens,
      enable_thinking: input.effectiveThinking,
      transport_body_bytes: input.transportBodyBytes,
      transport_largest_removable_component: input.transportComponents.largestRemovableComponent,
      turn_kind: input.samplingTurnKind,
      ...(chatSeed !== undefined ? { seed: chatSeed } : {})
    },
    requestBytes: requestBytesOf(input.transportComponents),
    promptLayerHashes: {
      system: hashReplayValue(host.systemPrompt),
      messages: hashReplayValue(requestMessages),
      runControls: hashReplayValue(
        [...host.activeRunControls.entries()].map(([key, entry]) => [key, entry.message])
      )
    },
    toolSchemaHash: hashReplayValue(toolSpecs ?? []),
    attachmentRefs: host.submitInput.traceAttachments.map((attachment) => ({
      id: attachment.id,
      name: attachment.originalPath.split(/[\\/]/).pop() ?? "attachment",
      ...(attachment.mimeType ? { mediaType: attachment.mimeType } : {}),
      ...(typeof attachment.sizeBytes === "number" ? { size: attachment.sizeBytes } : {})
    }))
  });
}

/**
 * Prefix-drift attribution: a trace that names WHICH key component changed
 * makes full re-prefills attributable (`measurePrefixReuse`). Recorded only
 * while a trace recorder is attached — that is precisely "this session is
 * being analysed" — because rendering the view is O(history).
 */
export function recordPrefixStability(
  host: Pick<OrchestratorHost, "traceRecorder"> & SubmitInputHost<"traceSubmitId">,
  tctx: TurnContext,
  requestMessages: ProviderMessage[],
  toolSpecs: ProviderToolDefinition[] | undefined,
  templateKwargs: { thinking: boolean; model: string }
): void {
  if (!host.traceRecorder) return;
  const view: RequestView = {
    messages: requestMessages,
    ...(toolSpecs ? { tools: toolSpecs } : {}),
    templateKwargs: JSON.stringify(templateKwargs)
  };
  const previous = tctx.lastRequestViewForPrefix;
  if (previous) {
    const reuse = measurePrefixReuse(previous, view);
    // `turnClass` IS the attribution: CONFIG-SWITCH means the tool block or the
    // template kwargs moved (T8's class), HISTORY-REWRITE means the already-served
    // message head moved, KALT means nothing survived. Append-only growth of
    // tool results is `normal` even when reusePercent of *next* is low.
    host.traceRecorder.record({
      type: "prefix_stability",
      submitId: host.submitInput.traceSubmitId,
      turn: tctx.loopCtx.output.turnCount,
      reusePercent: Math.round(reuse.reusePercent * 10) / 10,
      commonPrefixBytes: reuse.commonPrefixBytes,
      turnClass: reuse.turnClass
    });
  }
  tctx.lastRequestViewForPrefix = view;
}
