/**
 * Turn presentation events for the GUI (discard / ended).
 */

import { recordDiscard } from "../policy/intervention-telemetry.js";
import type { TurnDiscardEventAudit } from "../events.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import type { OrchestratorHost } from "./phases/types.js";
import type { TurnEnding } from "../store/agent-store-types.js";
import type { StreamRepetitionCut } from "./stream-handler.js";
import { truncate, truncateStart } from "../../utils/text-utils.js";
import { phrase, renderBasePhrase } from "../presentation/display-catalog/render-phrase.js";
import type { StepProseKey } from "../presentation/display-catalog/step-prose-en.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import type { SubmitInputHost } from "./host-submit-input-state.js";

/**
 * Why a visible discard happened. `text` is the base-language sentence (log,
 * event); `copy` is the catalog phrase each client shows in its UI language.
 * A discard that is not silent takes this type, so its wording cannot ship as
 * a bare English string.
 */
export interface DiscardReason {
  text: string;
  copy: DisplayPhrase;
}

/** The reason for a `discard.*` catalog key; its base text is rendered from the same phrase. */
export function discardReason(
  key: Extract<StepProseKey, `discard.${string}`>,
  args?: Record<string, string>
): DiscardReason {
  const copy = phrase(key, args);
  return { text: renderBasePhrase(copy), copy };
}

/** Trace-only: the repeating text is model output, so it never rides the client event. */
export interface TurnDiscardAudit extends TurnDiscardEventAudit {
  repetition?: StreamRepetitionCut;
  /** The call no repair could read (name and argument text), to tell its shape from the trace. */
  malformedCall?: string;
}

/** Enough to recognise a loop or a broken call's shape; traces stay small. @provenance cap */
const REPETITION_UNIT_TRACE_CHARS = 400;
/** @provenance cap */
const REPETITION_CONTEXT_TRACE_CHARS = 800;

export function discardVisibleAssistantTurn(
  host: Pick<OrchestratorHost, "id" | "eventEmitter"> &
    Partial<Pick<OrchestratorHost, "traceRecorder">> &
    SubmitInputHost<"traceSubmitId">,
  reason?: DiscardReason,
  fullAudit?: TurnDiscardAudit,
  silent = false,
  recommitted = false
): void {
  const { repetition, malformedCall, ...audit } = fullAudit ?? {};
  if (fullAudit) {
    console.info(
      "[orchestrator] turn_discarded",
      JSON.stringify({
        orchestratorId: host.id,
        reason: reason?.text,
        silent,
        recommitted,
        ...audit,
        ...(repetition
          ? { repetitionDetector: repetition.detector, repetitionChannel: repetition.channel }
          : {})
      })
    );
  }
  recordDiscard({
    silent,
    ...(audit.code !== undefined ? { code: audit.code } : {})
  });
  host.traceRecorder?.record({
    type: "turn_discarded",
    ...(host.submitInput.traceSubmitId ? { submitId: host.submitInput.traceSubmitId } : {}),
    ...(audit.code !== undefined ? { code: audit.code } : {}),
    silent,
    recommitted,
    ...(audit.contentChars !== undefined ? { contentChars: audit.contentChars } : {}),
    ...(audit.reasoningChars !== undefined ? { reasoningChars: audit.reasoningChars } : {}),
    ...(repetition
      ? {
          repetitionDetector: repetition.detector,
          repetitionChannel: repetition.channel,
          repetitionUnit: truncate(repetition.unit, REPETITION_UNIT_TRACE_CHARS, "…"),
          // What was cut: a spiral or a draft?
          ...(repetition.context
            ? {
                repetitionContext: truncateStart(repetition.context, REPETITION_CONTEXT_TRACE_CHARS)
              }
            : {})
        }
      : {}),
    ...(malformedCall
      ? { malformedCall: truncate(malformedCall, REPETITION_UNIT_TRACE_CHARS, "…") }
      : {})
  });
  host.eventEmitter.emit({
    type: "turn_discarded",
    orchestratorId: host.id,
    ...(reason ? { reason: reason.text, copy: reason.copy } : {}),
    ...(fullAudit ? { audit } : {}),
    ...(silent ? { silent: true } : {}),
    ...(recommitted ? { recommitted: true } : {})
  });
}

export function emitTurnEndedToClient(
  host: Pick<OrchestratorHost, "id" | "eventEmitter">,
  content: string,
  reasoningContent: string | undefined,
  toolCalls: ProviderToolCall[],
  ending: TurnEnding = {}
): void {
  host.eventEmitter.emit({
    type: "turn_ended",
    orchestratorId: host.id,
    content,
    ...(reasoningContent ? { reasoningContent } : {}),
    toolCalls,
    ...(ending.stopCode ? { stopCode: ending.stopCode } : {}),
    ...(ending.harnessBlocks?.length ? { harnessBlocks: ending.harnessBlocks } : {})
  });
}
