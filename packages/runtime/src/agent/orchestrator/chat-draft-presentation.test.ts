import { describe, expect, it, vi } from "vitest";
import { discardVisibleAssistantTurn } from "./chat-draft-presentation.js";
import { SubmitInputState } from "./host-submit-input-state.js";

describe("discardVisibleAssistantTurn repetition trace", () => {
  it("records the cut with a bounded unit and context, never on the client event", () => {
    const record = vi.fn();
    const emit = vi.fn();
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    discardVisibleAssistantTurn(
      {
        id: "o1",
        eventEmitter: { emit },
        traceRecorder: { record },
        submitInput: new SubmitInputState()
      } as unknown as Parameters<typeof discardVisibleAssistantTurn>[0],
      undefined,
      {
        code: "stream_repetition",
        repetition: {
          detector: "sentence",
          channel: "content",
          unit: "Mon, Tue. ".repeat(200),
          context: "Wed ".repeat(1_000)
        }
      }
    );
    const traced = record.mock.calls[0]?.[0];
    expect(traced).toMatchObject({
      type: "turn_discarded",
      code: "stream_repetition",
      repetitionDetector: "sentence",
      repetitionChannel: "content"
    });
    expect(traced.repetitionUnit.length).toBeLessThanOrEqual(401);
    expect(traced.repetitionContext.length).toBeLessThanOrEqual(801);
    expect(JSON.stringify(emit.mock.calls)).not.toContain("Mon, Tue");
  });
});
