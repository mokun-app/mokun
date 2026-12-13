import { describe, expect, it } from "vitest";

import { resolveGenerationResumePolicy } from "./generation-resume-policy.js";

describe("resolveGenerationResumePolicy", () => {
  it("allows interrupted stopped generations to resume", () => {
    expect(
      resolveGenerationResumePolicy({
        generating: false,
        generationPhase: "stopped",
        generationNotice: "Stopped by user"
      }).canResume
    ).toBe(true);
  });

  it("does not offer resume for model-unloaded provider failures", () => {
    const result = resolveGenerationResumePolicy({
      generating: false,
      generationPhase: "failed",
      generationNotice: "Model unloaded: Load the selected model in the provider, then try again."
    });

    expect(result.canResume).toBe(false);
    expect(result.unavailableReason).toContain("Load the selected model");
  });

  it("does not offer resume while already generating", () => {
    expect(
      resolveGenerationResumePolicy({
        generating: true,
        generationPhase: "working",
        generationNotice: undefined
      }).canResume
    ).toBe(false);
  });

  it("allows resume after payload-too-large when history was compacted in place", () => {
    expect(
      resolveGenerationResumePolicy({
        generating: false,
        generationPhase: "failed",
        generationNotice:
          "Agent stopped before provider call: request payload still too large after compaction (12 messages, 512KB). History was compacted in place — send a shorter follow-up or Continue to retry from the reduced context."
      }).canResume
    ).toBe(true);
  });

  it("allows resume after content-inspection 400 once history was trimmed", () => {
    expect(
      resolveGenerationResumePolicy({
        generating: false,
        generationPhase: "failed",
        generationNotice:
          'Provider rejected the request with HTTP 400; this is not a timeout. Body: {"error":{"message":"DataInspectionFailed: Input text data may contain inappropriate content.","type":"invalid_request_error"}} Request: model=x, messages=25.'
      }).canResume
    ).toBe(true);
  });

  it("allows resume after humanized content-inspection notices", () => {
    expect(
      resolveGenerationResumePolicy({
        generating: false,
        generationPhase: "failed",
        generationNotice:
          "Provider rejected the request: HTTP 400 — Input text data may contain inappropriate content. This is not a timeout."
      }).canResume
    ).toBe(true);
  });

  it("allows resume after hosted history-truncation 400s", () => {
    expect(
      resolveGenerationResumePolicy({
        generating: false,
        generationPhase: "failed",
        generationNotice:
          "Provider rejected the request with HTTP 400; this is not a timeout. Body: Message total contains 204 messages. [ERROR]: History was truncated/replaced — send a shorter prompt. Request: model=deepseek/deepseek-chat-v3, messages=204."
      }).canResume
    ).toBe(true);
  });

  it("allows resume after humanized hosted history-truncation notices", () => {
    expect(
      resolveGenerationResumePolicy({
        generating: false,
        generationPhase: "failed",
        generationNotice:
          "Provider rejected the request: HTTP 400 — Message total contains 204 messages. History was truncated/replaced — send a shorter prompt. This is not a timeout."
      }).canResume
    ).toBe(true);
  });

  it("allows resume after provider timeouts on long sessions", () => {
    expect(
      resolveGenerationResumePolicy({
        generating: false,
        generationPhase: "failed",
        generationNotice: "Provider request timed out after 120000ms — the connection was dropped"
      }).canResume
    ).toBe(true);
  });

  it("still blocks resume for non-recoverable schema 400s", () => {
    const result = resolveGenerationResumePolicy({
      generating: false,
      generationPhase: "failed",
      generationNotice:
        "Provider rejected the request with HTTP 400; this is not a timeout. Body: invalid tool schema. Request: model=x."
    });
    expect(result.canResume).toBe(false);
    expect(result.unavailableReason).toMatch(/invalid|Fix the provider/i);
  });

  it("allows resume after quota exhaustion so Continue retries after top-up", () => {
    expect(
      resolveGenerationResumePolicy({
        generating: false,
        generationPhase: "failed",
        generationNotice:
          "Out of credits: The selected provider has no remaining token balance. Top up the account, then continue."
      }).canResume
    ).toBe(true);
  });

  it("still blocks humanized schema 400s", () => {
    const result = resolveGenerationResumePolicy({
      generating: false,
      generationPhase: "failed",
      generationNotice:
        "Provider rejected the request: HTTP 400 — invalid tool schema. This is not a timeout."
    });
    expect(result.canResume).toBe(false);
  });

  it("decides by the structured failure kind before the notice text", () => {
    const failed = (
      generationFailureKind: Parameters<
        typeof resolveGenerationResumePolicy
      >[0]["generationFailureKind"],
      generationNotice: string
    ) =>
      resolveGenerationResumePolicy({
        generating: false,
        generationPhase: "failed",
        generationNotice,
        generationFailureKind
      });

    const missing = failed("model_not_found", "Model not available: anything");
    expect(missing.canResume).toBe(false);
    expect(missing.unavailableReason).toContain("model picker");
    // The kind wins over wording the text rules would block on.
    expect(failed("provider_unreachable", "invalid request while connecting").canResume).toBe(true);
    // Coarse kinds defer to the notice rules (overflow 400 resumes, schema 400 does not).
    expect(
      failed(
        "provider_rejected",
        "Provider rejected the request: HTTP 400 — context window exceeded."
      ).canResume
    ).toBe(true);
    expect(
      failed("provider_rejected", "Provider rejected the request: HTTP 400 — invalid tool schema.")
        .canResume
    ).toBe(false);
  });

  it("ignores a stale failure kind on a user stop", () => {
    expect(
      resolveGenerationResumePolicy({
        generating: false,
        generationPhase: "stopped",
        generationNotice: "Stopped by user",
        generationFailureKind: "model_not_found"
      }).canResume
    ).toBe(true);
  });

  describe("a run that ended idle short of done", () => {
    const idle = {
      generating: false,
      generationPhase: "idle",
      generationNotice: undefined
    } as const;
    const msg = (m: Record<string, unknown>) =>
      ({ id: "m", order: 1, createdAt: 1, ...m }) as never;

    it("offers Continue when the newest message is a harness stop", () => {
      expect(
        resolveGenerationResumePolicy({
          ...idle,
          messages: [
            msg({ role: "user", text: "build it" }),
            msg({ role: "assistant", text: "paused", stopCode: "max_turns" })
          ]
        }).canResume
      ).toBe(true);
    });

    it("offers Continue after a crash notice", () => {
      expect(
        resolveGenerationResumePolicy({
          ...idle,
          messages: [msg({ role: "system", text: "x", noticeKind: "run_interrupted" })]
        }).canResume
      ).toBe(true);
    });

    it("offers nothing after an ordinary answer or once the stop is no longer newest", () => {
      const stop = msg({ role: "assistant", text: "paused", stopCode: "tool_failures" });
      for (const messages of [
        [msg({ role: "assistant", text: "done" })],
        [stop, msg({ role: "user", text: "ok" })],
        []
      ]) {
        const verdict = resolveGenerationResumePolicy({ ...idle, messages });
        expect(verdict.canResume).toBe(false);
        expect(verdict.unavailablePhrase).toBeDefined();
      }
    });

    it("stays blocked while generating", () => {
      expect(
        resolveGenerationResumePolicy({
          generating: true,
          generationPhase: "idle",
          generationNotice: undefined,
          messages: [msg({ role: "assistant", text: "paused", stopCode: "max_turns" })]
        }).canResume
      ).toBe(false);
    });
  });
});
