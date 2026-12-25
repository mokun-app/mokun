import { type AssembleToolSurfaceResult } from "./assemble-request-tool-surface.js";
import { type AssembleContextBudgetResult } from "./assemble-request-context-budget.js";
import {
  resolveTurnSampling,
  type SamplingHost,
  type TurnModel
} from "./assemble-request-turn-model.js";
import {
  recordContextTrace,
  recordPrefixStability,
  type TraceHost
} from "./assemble-request-trace.js";
import { buildContextBreakdown } from "../../context-breakdown.js";
import type { OrchestratorHost, TurnContext } from "./types.js";

/** The tool-surface values `TurnContext` carries for one request. */
export type TurnToolSurface = Pick<
  AssembleToolSurfaceResult,
  | "toolSpecs"
  | "structuredToolModeThisTurn"
  | "inbandDialectThisTurn"
  | "forceRequiredToolChoiceThisTurn"
  | "researchOnlyTurn"
>;

/** The values of a settled request that `TurnContext` carries to the stream phase. */
interface SettledRequest {
  turnStart: number;
  turnModel: TurnModel;
  runLevelThinking: boolean;
  effectiveThinking: boolean;
  budget: AssembleContextBudgetResult;
  surface: TurnToolSurface;
}

/** Pairs calibration, samples, traces and publishes the request onto `tctx`. */
export function publishSettledRequest(
  host: SamplingHost & TraceHost & Pick<OrchestratorHost, "eventEmitter" | "history" | "id">,
  tctx: TurnContext,
  settled: SettledRequest
): void {
  const { turnStart, turnModel, runLevelThinking, effectiveThinking, budget, surface } = settled;
  const { selectedModel, modelProfile } = turnModel;
  // Pair this request's RAW tokenizer count with the usage the provider will report.
  tctx.calibrationModelId = selectedModel;
  tctx.calibrationEstimatedTokens = budget.rawPromptTokensFor(surface.toolSpecs);
  tctx.calibrationPromptChars = budget.promptChars;
  host.eventEmitter.emit({
    type: "stream_telemetry",
    orchestratorId: host.id,
    promptTokens: budget.estimatedPromptTokens,
    contextBreakdown: buildContextBreakdown({
      messages: budget.historyMessages,
      toolSpecs: surface.toolSpecs,
      compactAtTokens: budget.contextBudget,
      noticeOrigin: (content) => host.history.noticeOriginOf(content)
    })
  });

  // Both surfaces: a chat reasoning spiral can run to the output cap; the cut
  // goes through the shared bounded `stream_repetition` recovery, which
  // already handles chat (handleRepetitionCut).
  tctx.streamHandler.cutReasoningRepetition = effectiveThinking;
  // Append-only by construction: served controls live in history
  // (run-control-delivery.ts), so every request is a prefix of the next.
  const requestMessages = budget.historyMessages;

  const { samplingTurnKind, samplingParams, chatSeed } = resolveTurnSampling(
    host,
    modelProfile,
    effectiveThinking,
    surface
  );
  recordContextTrace(host, {
    selectedModel,
    modelProfile,
    samplingParams,
    completionMaxTokens: budget.completionMaxTokens,
    effectiveThinking,
    transportBodyBytes: budget.transportBodyBytes,
    transportComponents: budget.transportComponents,
    samplingTurnKind,
    chatSeed,
    requestMessages,
    toolSpecs: surface.toolSpecs
  });
  recordPrefixStability(host, tctx, requestMessages, surface.toolSpecs, {
    thinking: effectiveThinking,
    model: selectedModel
  });

  Object.assign(tctx, {
    turnStart,
    selectedModel,
    modelProfile,
    requestMessages,
    contextBudget: budget.contextBudget,
    completionMaxTokens: budget.completionMaxTokens,
    effectiveThinking,
    sessionTemplateThinking: runLevelThinking,
    ...surface,
    samplingParams,
    chatSeed
  } satisfies Partial<TurnContext>);
}
