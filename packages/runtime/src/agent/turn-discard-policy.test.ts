import { describe, expect, it } from "vitest";

import { renderNoticeText } from "./presentation/display-catalog/notices.js";
import { resolveTurnDiscardNotice, type TurnDiscardSignal } from "./turn-discard-policy.js";

/** The stored (base-language) text of the notice, or null when there is none. */
function discardText(signal: TurnDiscardSignal): string | null {
  const notice = resolveTurnDiscardNotice(signal);
  return notice && (renderNoticeText("en", "turn_discarded", notice) ?? null);
}

describe("resolveTurnDiscardNotice", () => {
  it("never stays silent when a gate retracts a committed answer", () => {
    const notice = discardText({
      code: "verification_incomplete",
      hasFailedToolRow: false,
      hadCommittedAnswer: true
    });
    expect(notice).toContain("withdrew the completed answer");
    expect(notice).toContain("verification incomplete");
  });

  it("stays quiet for soft-continue on an uncommitted draft", () => {
    expect(
      discardText({
        code: "text_only_tool_plan",
        hasFailedToolRow: false,
        hadCommittedAnswer: false
      })
    ).toBeNull();
    expect(
      discardText({
        code: "narrated_missing_tool",
        hasFailedToolRow: false,
        hadCommittedAnswer: false
      })
    ).toBeNull();
    expect(
      discardText({
        code: "surface_miss",
        hasFailedToolRow: false,
        hadCommittedAnswer: false,
        reason: "Mokun restored missing tool(s) and is retrying."
      })
    ).toBeNull();
    expect(
      discardText({
        code: "tool_surface_missing",
        hasFailedToolRow: false,
        hadCommittedAnswer: false
      })
    ).toBeNull();
  });

  it("still says something when a committed answer has no code", () => {
    expect(discardText({ hasFailedToolRow: false, hadCommittedAnswer: true })).toBe(
      "Mokun withdrew the completed answer and is retrying this turn."
    );
  });

  it("lets the call site own the wording when it has real prose", () => {
    expect(
      discardText({
        reason: "Mokun stopped a repetitive response and is retrying this turn.",
        code: "stream_repetition",
        hasFailedToolRow: false,
        hadCommittedAnswer: true
      })
    ).toBe("Mokun stopped a repetitive response and is retrying this turn.");
  });

  it("defers to the failed tool row instead of stacking a banner on it", () => {
    expect(
      discardText({
        code: "verification_incomplete",
        hasFailedToolRow: true,
        hadCommittedAnswer: true
      })
    ).toBeNull();
  });

  it("humanizes the audit code of a committed-answer withdrawal", () => {
    expect(
      discardText({
        code: "fidelity_exhausted",
        hasFailedToolRow: false,
        hadCommittedAnswer: true
      })
    ).toContain("fidelity exhausted");
  });

  it("says nothing when the same answer is re-committed in this frame", () => {
    expect(
      discardText({
        hasFailedToolRow: false,
        recommitted: true,
        hadCommittedAnswer: true
      })
    ).toBeNull();
    expect(discardText({ hasFailedToolRow: false, hadCommittedAnswer: true })).not.toBeNull();
  });

  it("uses a short retry note for hard invalidation before commit", () => {
    expect(
      discardText({
        code: "xml_tool_remnant",
        hasFailedToolRow: false,
        hadCommittedAnswer: false
      })
    ).toContain("retrying this turn");
  });

  it("shows a transport retry's structured line on an uncommitted draft", () => {
    expect(
      discardText({
        code: "transport_retry",
        transport: {
          variant: "provider_retry",
          failure: "not_serving",
          seconds: 3,
          attempt: 1,
          limit: 4
        },
        hasFailedToolRow: false,
        hadCommittedAnswer: false
      })
    ).toBe("Provider is not answering. Mokun is retrying in 3s (attempt 1/4).");
  });
});
