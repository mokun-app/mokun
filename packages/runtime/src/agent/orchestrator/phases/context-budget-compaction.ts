import type {
  ProviderMessage,
  ProviderToolDefinition
} from "../../../provider/openai-compatible-gateway.js";
import type { ModelRuntimeProfile } from "../../../models/model-runtime-profile.js";
import { getTokenEstimateCalibration } from "../../../models/token-calibration.js";
import { estimatePromptTokens } from "../../turn/provider-limits/provider-payload-policy.js";
import type { ModelRole } from "../../../models/types.js";
import type { CompactionBridgeTurn } from "../../turn/history/history-manager-types.js";
import { type CompactBeforeSendHost } from "./assemble-request-compaction.js";
import { type TailHost } from "./assemble-request-tails.js";
import type { OrchestratorHost, TurnContext } from "./types.js";
import { applyInbandDialectToRequest } from "../inband-render.js";
import type { UserActClass } from "../../task-harness/task-harness-types.js";
import type { SubmitInputHost } from "../host-submit-input-state.js";

export interface AssembleContextBudgetInput {
  role: ModelRole;
  historyMessages: ProviderMessage[];
  toolSpecs: ProviderToolDefinition[] | undefined;
  modelProfile: ModelRuntimeProfile;
  selectedModel: string;
  effectiveThinking: boolean;
  sessionTemplateThinking: boolean;
  researchOnlyTurn: boolean;
  /** Submit act class — latest implementation intent suppresses research chrome. */
  actClass?: UserActClass;
  modelFamilyTailHint: string | undefined;
  applyModelFamilySystemHint: (messages: ProviderMessage[]) => ProviderMessage[];
  /** When set, every rebuild from native history must re-apply dialect. */
  inbandDialect?: import("../../dialect/dialect-types.js").Dialect;
}

/**
 * Calibrated estimate: gpt-tokenizer count × learned per-model ratio (from
 * provider-reported usage.prompt_tokens vs our prior estimates). The raw count
 * of every measured message list is kept so the caller's calibration pairing
 * does not tokenize the final request again.
 */
export function createPromptEstimator(
  toolSpecs: ProviderToolDefinition[] | undefined,
  model: string
): {
  calibrated: (messages: ProviderMessage[]) => number;
  rawFor: (messages: ProviderMessage[], specs: ProviderToolDefinition[] | undefined) => number;
} {
  const measured = new WeakMap<ProviderMessage[], number>();
  return {
    calibrated: (messages) => {
      const raw = estimatePromptTokens(messages, toolSpecs);
      measured.set(messages, raw);
      return Math.round(raw * getTokenEstimateCalibration(model));
    },
    rawFor: (messages, specs) =>
      (specs === toolSpecs ? measured.get(messages) : undefined) ??
      estimatePromptTokens(messages, specs)
  };
}

export function renderServedRequestView(
  host: Pick<OrchestratorHost, "acc">,
  input: Pick<AssembleContextBudgetInput, "applyModelFamilySystemHint" | "inbandDialect">,
  messages: ProviderMessage[]
): ProviderMessage[] {
  const hinted = input.applyModelFamilySystemHint(messages);
  if (!input.inbandDialect) return hinted;
  const tools = host.acc.inbandTools;
  if (!tools?.length) return hinted;
  return applyInbandDialectToRequest(hinted, input.inbandDialect, tools);
}

export type AssembleContextBudgetHost = TailHost &
  CompactBeforeSendHost &
  Pick<
    OrchestratorHost,
    | "gateway"
    | "gatewayForRole"
    | "getMaxPromptTokens"
    | "getServedContextTokens"
    | "prepareServingModel"
    | "recoveryCount"
    | "reasoningEffort"
    | "responseMode"
    | "setRunControl"
    | "systemPrompt"
    | "withRunControls"
  > &
  SubmitInputHost<"reasoningDisableEffort" | "thinkingDemotedThisSubmit">;

/** What one assemble pass fixes before it measures anything. */
export interface BudgetPass {
  host: AssembleContextBudgetHost;
  input: AssembleContextBudgetInput;
  loopCtx: TurnContext["loopCtx"];
  contextBudget: number;
  bridgeTurn: CompactionBridgeTurn;
  estimator: ReturnType<typeof createPromptEstimator>;
}

/** The history the pass is compacting, with its running size estimate. */
export interface CompactionProgress {
  historyMessages: ProviderMessage[];
  estimatedPromptTokens: number;
  compactedThisAssemble: boolean;
}

/**
 * Compaction attempts the recovery budget allows per turn.
 * @provenance design — one retry past a failed summary call, one more for a shrunk keep window.
 */
export const COMPACTION_ATTEMPTS_PER_TURN = 3;

export function compactionBudgetKey(turnCount: number): string {
  return `compaction:${turnCount}`;
}

/** Compacts over-budget history, then rebuilds the served request view. */
export async function compactOverBudget(
  pass: BudgetPass,
  progress: CompactionProgress,
  compactionPressureTokens: number
): Promise<void> {
  const { host, input, loopCtx, contextBudget, bridgeTurn, estimator } = pass;
  // Prefer generationPhase "compacting" (via compaction_activity events) over
  // status:"thinking" — the latter flips isLoading and resets chrome mid-turn.
  // `contextBudget` already includes Settings → Safety Buffer
  // (maxContextTokens × (100 - safetyBufferPercent) / 100).
  try {
    const compactionRecovery = host.recordRecovery(
      {
        kind: "compaction",
        subject: `turn ${loopCtx.output.turnCount}`,
        causeCode: "prompt_budget_exceeded",
        budgetKey: compactionBudgetKey(loopCtx.output.turnCount),
        cause: `prompt pressure tokens ${compactionPressureTokens} (estimate ${progress.estimatedPromptTokens}) exceeded budget ${contextBudget}`,
        remedy: "compact older history while preserving recent turns and anchors",
        scope: "submit"
      },
      COMPACTION_ATTEMPTS_PER_TURN
    );
    // Pass pressure tokens so history compaction agrees with the assemble gate
    // (token-pressure shrinks keep-recent instead of turn-count vetoing).
    const compaction = compactionRecovery.allowed
      ? await host.history.maybeCompactHistory(input.role, contextBudget, {
          tokenPressure: true,
          estimatedTokens: compactionPressureTokens,
          bridgeTurn
        })
      : { compacted: false, summary: undefined };
    if (compaction.compacted) {
      progress.compactedThisAssemble = true;
      await host.afterStructuralCompaction(compaction.summary);
    }
    progress.historyMessages = renderServedRequestView(
      host,
      input,
      host.withRunControls(await host.history.buildRequestMessages(host.systemPrompt))
    );
    progress.estimatedPromptTokens = estimator.calibrated(progress.historyMessages);
  } catch (error) {
    // Compaction failure is non-fatal — proceed with the full history.
    // The provider may truncate or reject, but that's better than crashing.
    console.warn("[context-budget] compaction failed; sending the full history.", error);
  }
}
