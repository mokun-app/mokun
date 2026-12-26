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
import {
  handleEmptyTurn,
  handleToolSnapshotMisses,
  rewriteInboundCalls,
  type EmptyTurnHost,
  type SnapshotMissHost
} from "./stream-turn-gates-quality.js";
import {
  handleCutAnswer,
  handleCutToolCall,
  handleTruncatedWrites,
  type CutAnswerHost,
  type CutToolCallHost,
  type TruncatedWritesHost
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
  EmptyTurnHost &
  SnapshotMissHost &
  TruncatedWritesHost &
  Parameters<typeof rewriteInboundCalls>[0] &
  Pick<OrchestratorHost, "acc"> &
  Parameters<typeof handleAnswerChannelBackstop>[0] &
  CutToolCallHost &
  CutAnswerHost &
  MalformedToolJsonHost;

type GateResult = StreamTurnOutcome | null;

/** One pre-flight gate: an outcome ends the pass, `null` hands the turn to the next gate. */
interface StreamTurnGate {
  id: string;
  run(
    host: StreamTurnGatesHost,
    tctx: TurnContext,
    state: StreamTurnGateMutableState,
    helpers: StreamTurnGateHelpers
  ): GateResult | Promise<GateResult>;
}

/**
 * The gates in decision order: the array order IS the precedence. Stream cuts
 * come first, then the shape of what arrived (calls rewritten, empty turn,
 * calls the snapshot does not offer, truncated writes), then the answer text.
 */
export const STREAM_TURN_GATES: readonly StreamTurnGate[] = [
  { id: "repetition-cut", run: handleRepetitionCut },
  {
    id: "write-path-cut",
    run: (host, tctx, _state, helpers) => handleWritePathCut(host, tctx, helpers)
  },
  {
    id: "fabrication-cut",
    run: (host, tctx, _state, helpers) => handleFabricationCut(host, tctx, helpers)
  },
  // A call the output limit cut open is not malformed JSON: it never runs,
  // and the retry is told to send it in parts (write-completion plane).
  { id: "cut-tool-call", run: handleCutToolCall },
  { id: "malformed-tool-json", run: handleMalformedToolJson },
  { id: "inbound-rewrite", run: (host, _tctx, state) => rewriteInboundCalls(host, state) },
  { id: "empty-turn", run: handleEmptyTurn },
  { id: "tool-snapshot-miss", run: handleToolSnapshotMisses },
  { id: "truncated-write", run: handleTruncatedWrites },
  { id: "answer-channel", run: handleAnswerChannelBackstop },
  { id: "cut-answer", run: handleCutAnswer }
];

export const STREAM_TURN_GATE_ORDER = STREAM_TURN_GATES.map((gate) => gate.id);

/**
 * Runs `gates` in order until one returns an outcome. A synchronous gate is
 * not awaited, so no other task runs between two gates that decide at once.
 */
export async function runStreamTurnGateList(
  gates: readonly StreamTurnGate[],
  host: StreamTurnGatesHost,
  tctx: TurnContext,
  state: StreamTurnGateMutableState,
  helpers: StreamTurnGateHelpers
): Promise<GateResult> {
  for (const gate of gates) {
    const result = gate.run(host, tctx, state, helpers);
    const outcome = result instanceof Promise ? await result : result;
    if (outcome) return outcome;
  }
  return null;
}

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
  const outcome = await runStreamTurnGateList(STREAM_TURN_GATES, host, tctx, state, helpers);
  if (outcome) return outcome;

  return {
    kind: "turn_ready",
    toolCalls: state.toolCalls,
    content: state.content,
    reasoningContent: helpers.reasoningContentForTurn
  };
}
