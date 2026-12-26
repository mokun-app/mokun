/**
 * The warm append-turn shape of a compaction bridge call. Both the automatic
 * pressure path (`phases/assemble-request-context-budget.ts`) and the user's
 * `/compact` (`user-compaction.ts`) build it here, so neither can drift from
 * the live request's prefix or lose the run's cancel signal.
 */

import type { OwnerCallbacksHost } from "./host-owner-callbacks.js";
import type {
  ProviderMessage,
  ProviderToolDefinition
} from "../../provider/openai-compatible-gateway.js";
import type { ModelRuntimeProfile } from "../../models/model-runtime-profile.js";
import type { ModelRole } from "../../models/types.js";
import { resolveSamplingParams } from "../../models/sampling-policy.js";
import type { ReasoningEffortWire } from "../thinking-mode-config.js";
import { resolvePreDiscoveryContextTokens } from "../turn/provider-limits/provider-payload-policy.js";
import type { CompactionBridgeTurn } from "../turn/history/history-manager-types.js";
import type { OrchestratorHost } from "./phases/types.js";

export type CompactionBridgeTurnHost = Pick<
  OrchestratorHost,
  "systemPrompt" | "activeRunControls"
> &
  OwnerCallbacksHost<"getServedContextTokens">;

export interface CompactionBridgeTurnSource {
  role: ModelRole;
  modelId: string;
  /** Without a profile the ceiling is whatever the served window reports. */
  modelProfile: ModelRuntimeProfile | undefined;
  /** The live (run-frozen) tool block. */
  tools: ProviderToolDefinition[] | undefined;
  /** Session-frozen template kwargs flag. */
  enableThinking: boolean;
  /** The effort the live turn sends — template input, so the bridge must send it too. */
  reasoningEffort: ReasoningEffortWire | undefined;
  /** Native history → the head the live turn serves (family hint, in-band catalog). */
  renderLivePrefix: ((messages: ProviderMessage[]) => ProviderMessage[]) | undefined;
  abortSignal: AbortSignal | undefined;
}

export function buildCompactionBridgeTurn(
  host: CompactionBridgeTurnHost,
  source: CompactionBridgeTurnSource
): CompactionBridgeTurn {
  const { role, modelId, modelProfile } = source;
  const sampling = resolveSamplingParams({
    table: modelProfile?.sampling,
    thinkingEnabled: source.enableThinking,
    turnKind: "precise"
  });
  return {
    systemPrompt: host.systemPrompt,
    tools: source.tools,
    enableThinking: source.enableThinking,
    ...(source.reasoningEffort ? { reasoningEffort: source.reasoningEffort } : {}),
    ...(sampling ? { sampling } : {}),
    readRunControlTail: (): ProviderMessage[] =>
      [...host.activeRunControls.values()].map((entry) => entry.message),
    contextCeilingTokens:
      host.owner.getServedContextTokens?.(role, modelId) ??
      (modelProfile ? resolvePreDiscoveryContextTokens(modelProfile) : undefined),
    ...(source.renderLivePrefix ? { renderLivePrefix: source.renderLivePrefix } : {}),
    ...(source.abortSignal ? { abortSignal: source.abortSignal } : {})
  };
}
