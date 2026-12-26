/**
 * Pre-flight interpretation gates after tool-call resolution.
 */

import type { StreamTurnOutcome, OrchestratorHost, TurnContext } from "./types.js";
import { setStructuredRunControl, type RunControlHost } from "../run-controls.js";
import {
  buildStreamRetryRecoveryMode,
  type RecoveryModeState
} from "../../policy/recovery/recovery-mode.js";
import { handleAnswerChannelBackstop } from "./stream-turn-gates-answer-channel.js";
import {
  handleFabricationCut,
  handleRepetitionCut,
  handleWritePathCut
} from "./stream-turn-gates-recovery.js";
import {
  handleMalformedToolJson,
  type MalformedToolJsonHost
} from "./stream-turn-malformed-json.js";
import { handleQualityAndToolIntegrity } from "./stream-turn-gates-quality.js";
import {
  handleCutAnswer,
  handleCutToolCall,
  type CutAnswerHost,
  type CutToolCallHost
} from "./stream-turn-gates-truncated.js";
import type {
  StreamTurnGateHelpers,
  StreamTurnGateInput,
  StreamTurnGateMutableState
} from "./stream-turn-gates-shared.js";
import type { RunControlKey } from "../run-control-keys.js";

export type StreamTurnGatesHost = RunControlHost &
  Pick<OrchestratorHost, "responseMode"> &
  Parameters<typeof handleRepetitionCut>[0] &
  Parameters<typeof handleWritePathCut>[0] &
  Parameters<typeof handleQualityAndToolIntegrity>[0] &
  Parameters<typeof handleAnswerChannelBackstop>[0] &
  CutToolCallHost &
  CutAnswerHost &
  MalformedToolJsonHost;

/** Runs every pre-flight gate; returns a control outcome or `turn_ready`. */
export async function runStreamTurnGates(
  host: StreamTurnGatesHost,
  tctx: TurnContext,
  input: StreamTurnGateInput
): Promise<StreamTurnOutcome> {
  const state: StreamTurnGateMutableState = {
    toolCalls: input.toolCalls,
    content: input.content
  };
  const setRecoveryControl = (
    key: RunControlKey,
    mode: RecoveryModeState,
    options?: { oneShot?: boolean; ttlTurns?: number }
  ): void => {
    setStructuredRunControl(host, key, { kind: "recovery-mode", mode }, options);
  };
  const setStreamRetryText = (
    key: RunControlKey,
    summary: string,
    options?: { oneShot?: boolean; ttlTurns?: number; answerAllowed?: boolean }
  ): void => {
    const { answerAllowed, ...controlOptions } = options ?? {};
    setRecoveryControl(
      key,
      buildStreamRetryRecoveryMode(summary, {
        answerAllowed: answerAllowed === true && host.responseMode === "chat"
      }),
      controlOptions
    );
  };
  const helpers: StreamTurnGateHelpers = {
    reasoningContentForTurn: input.reasoningContentForTurn,
    finishVisibleChatTurn: input.finishVisibleChatTurn,
    setRecoveryControl,
    setStreamRetryText
  };

  // Pre-flight gates run BEFORE turn_ended so the UI never commits a message
  // that is immediately retracted.
  const earlyRecovery =
    handleRepetitionCut(host, tctx, state, helpers) ??
    handleWritePathCut(host, tctx, helpers) ??
    handleFabricationCut(host, tctx, helpers) ??
    // A call the output limit cut open is not malformed JSON: it never runs,
    // and the retry is told to send it in parts (write-completion plane).
    handleCutToolCall(host, tctx, state) ??
    handleMalformedToolJson(host, tctx, state, helpers);
  if (earlyRecovery) return earlyRecovery;

  const qualityOutcome = await handleQualityAndToolIntegrity(host, tctx, state, helpers);
  if (qualityOutcome) return qualityOutcome;

  const answerChannelOutcome = handleAnswerChannelBackstop(host, tctx, state, helpers);
  if (answerChannelOutcome) return answerChannelOutcome;

  const cutAnswerOutcome = handleCutAnswer(host, tctx, state, helpers);
  if (cutAnswerOutcome) return cutAnswerOutcome;

  return {
    kind: "turn_ready",
    toolCalls: state.toolCalls,
    content: state.content,
    reasoningContent: helpers.reasoningContentForTurn
  };
}
