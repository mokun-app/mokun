import { describe, expect, it, vi } from "vitest";

import type { TurnDiscardedAgentEvent } from "../../events.js";
import { renderNoticeText } from "../../../display-catalog/notices.js";
import { STEP_PROSE_EN, type StepProseKey } from "../../../display-catalog/step-prose-en.js";
import { renderStepPhrase } from "../../../display-catalog/step-phrases.js";
import { DISPLAY_LOCALES } from "../../../utils/display-locale.js";
import { resolveTurnDiscardNotice } from "../../turn-discard-policy.js";
import { discardVisibleAssistantTurn, type TurnDiscardAudit } from "../chat-draft-presentation.js";
import { discardReason, type DiscardReason } from "../../turn/run/discard-reason.js";
import { writeCompletionDiscardReason } from "../../turn/write/write-completion-recovery.js";
import type { WriteCompletionStrategy } from "../../turn/write/write-completion-policy.js";
import { handleFabricationCut, handleWritePathCut } from "./stream-turn-gates-recovery.js";
import type { StreamTurnGateHelpers } from "./stream-turn-gates-shared.js";
import type { OrchestratorHost, TurnContext } from "./types.js";
import { SubmitInputState } from "../host-submit-input-state.js";

/** Emits one visible discard through the real discard function and returns the event. */
function emitDiscard(reason: DiscardReason): TurnDiscardedAgentEvent {
  const emit = vi.fn();
  discardVisibleAssistantTurn(
    { id: "main", eventEmitter: { emit } as never, submitInput: new SubmitInputState() },
    reason,
    {
      code: "test"
    }
  );
  return emit.mock.calls[0]![0] as TurnDiscardedAgentEvent;
}

/** The notice a client in `locale` reads for a discard event that retracted a committed answer. */
function noticeText(locale: "en" | "de", event: TurnDiscardedAgentEvent): string | undefined {
  const notice = resolveTurnDiscardNotice({
    reason: event.reason,
    copy: event.copy,
    code: event.audit?.code,
    hasFailedToolRow: false,
    hadCommittedAnswer: true
  });
  return notice ? renderNoticeText(locale, "turn_discarded", notice) : undefined;
}

describe("visible discard reasons", () => {
  it("carries the phrase beside the base text and renders in German, not the English sentence", () => {
    const event = emitDiscard(discardReason("discard.empty_response"));
    expect(event.reason).toBe("The model returned an empty response. Mokun is retrying.");
    expect(event.copy).toEqual({ key: "discard.empty_response" });
    expect(noticeText("en", event)).toBe(event.reason);
    expect(noticeText("de", event)).toBe(
      "Das Modell hat eine leere Antwort geliefert. Mokun versucht es erneut."
    );
  });

  it("keeps the English text for a stored notice that has no phrase", () => {
    const notice = resolveTurnDiscardNotice({
      reason: "Older sentence.",
      hasFailedToolRow: false,
      hadCommittedAnswer: true
    });
    expect(renderNoticeText("de", "turn_discarded", notice!)).toBe("Older sentence.");
  });

  const SAMPLE_ARGS: Record<string, Record<string, string>> = {
    "discard.malformed_retry": { tools: "tool_a" },
    "discard.malformed_inband": { tools: "tool_a" },
    "discard.malformed_structured": { tools: "tool_a" },
    "discard.rejected_output": { tools: "tool_a", inband: "1" },
    "discard.cut_call": { tool: "tool_a" },
    "discard.write_limit_chunked": { tools: "tool_a/tool_b" }
  };
  const keys = (Object.keys(STEP_PROSE_EN) as StepProseKey[]).filter((key) =>
    key.startsWith("discard.")
  );

  it("has the call-site phrases", () => {
    expect(keys).toHaveLength(16);
  });

  it.each(keys)("%s renders in every UI language, differently from English", (key) => {
    const copy = { key, ...(SAMPLE_ARGS[key] ? { args: SAMPLE_ARGS[key] } : {}) };
    const english = renderStepPhrase("en", copy);
    expect(english).toBeTruthy();
    for (const locale of DISPLAY_LOCALES) {
      const text = renderStepPhrase(locale, copy);
      expect(text, `${locale} ${key}`).toBeTruthy();
      if (locale !== "en") expect(text).not.toBe(english);
      if (SAMPLE_ARGS[key]?.tool) expect(text).toContain(SAMPLE_ARGS[key].tool);
      if (SAMPLE_ARGS[key]?.tools) expect(text).toContain(SAMPLE_ARGS[key].tools);
    }
  });

  it("keeps the English base text of the call-site sentences byte-identical", () => {
    expect(discardReason("discard.malformed_inband", { tools: "tool_a" }).text).toBe(
      "Tool call was incomplete or malformed (tool_a). Retrying with in-band tool syntax."
    );
    expect(discardReason("discard.malformed_retry").text).toBe(
      "Tool call was incomplete or malformed. Retrying."
    );
    expect(discardReason("discard.rejected_output", { tools: "tool_a", inband: "1" }).text).toBe(
      "The provider rejected the tool call (tool_a) as invalid model output. Retrying with in-band tool syntax."
    );
    expect(discardReason("discard.rejected_output").text).toBe(
      "The provider rejected the model output as invalid. Retrying."
    );
    expect(discardReason("discard.cut_call", { tool: "tool_a" }).text).toBe(
      "The tool_a call was cut off before it was complete and did not run. Retrying."
    );
  });

  it("states each truncated-write strategy in German", () => {
    const strategies = ["artifact", "run_analysis", "read_then_replace", "chunked_create_append"];
    const texts = strategies.map((kind) => {
      const reason = writeCompletionDiscardReason({ kind } as WriteCompletionStrategy);
      expect(reason.text).toMatch(/^File write hit the token limit/);
      return noticeText("de", emitDiscard(reason));
    });
    expect(new Set(texts).size).toBe(4);
    for (const text of texts) expect(text).toMatch(/^Das Schreiben der Datei/);
  });
});

function gateHost() {
  const events: TurnDiscardedAgentEvent[] = [];
  const emit = (event: unknown) => events.push(event as TurnDiscardedAgentEvent);
  const host = {
    id: "main",
    eventEmitter: { emit },
    recordRecovery: vi.fn((event: object, limit: number) => ({
      ...event,
      attempt: 1,
      limit,
      allowed: true
    })),
    discardVisibleAssistantTurn: (reason?: DiscardReason, audit?: TurnDiscardAudit) =>
      discardVisibleAssistantTurn(
        { id: "main", eventEmitter: { emit } as never, submitInput: new SubmitInputState() },
        reason,
        audit
      ),
    loopGuard: { recordTurn: vi.fn() }
  };
  const helpers = { setRecoveryControl: vi.fn(), setStreamRetryText: vi.fn() };
  return { host, helpers: helpers as unknown as StreamTurnGateHelpers, events };
}

describe("stream gates hand the client a phrase", () => {
  it("write-path cut", () => {
    const { host, helpers, events } = gateHost();
    const tctx = {
      streamHandler: { isStreamCutForWritePath: () => true, getWritePathAbort: () => undefined }
    } as unknown as TurnContext;
    handleWritePathCut(host as unknown as OrchestratorHost, tctx, helpers);
    expect(events[0]?.copy).toEqual({ key: "discard.write_path" });
    expect(noticeText("de", events[0]!)).toMatch(/Schreibpfad/);
  });

  it("fabricated tool result", () => {
    const { host, helpers, events } = gateHost();
    const tctx = {
      streamHandler: { isStreamCutForFabrication: () => true, getFabricatedMarker: () => "<r>" }
    } as unknown as TurnContext;
    handleFabricationCut(host as unknown as OrchestratorHost, tctx, helpers);
    expect(events[0]?.copy).toEqual({ key: "discard.fabricated_result" });
    expect(noticeText("de", events[0]!)).toMatch(/Tool-Ergebnis/);
  });
});
