import { describe, expect, it } from "vitest";
import {
  isHarnessChromeOnlyAssistantText,
  sanitizeUserVisibleAssistantText
} from "./sanitize-user-visible-assistant.js";

describe("sanitize-user-visible-assistant", () => {
  it("detects messages that hold nothing but tagged control text", () => {
    expect(
      isHarnessChromeOnlyAssistantText("<system-reminder>\nkeep going\n</system-reminder>")
    ).toBe(true);
    expect(isHarnessChromeOnlyAssistantText("Here is the solar system.")).toBe(false);
    expect(isHarnessChromeOnlyAssistantText("[AUTO VERIFY] is a label in my notes")).toBe(false);
  });

  it("does not judge a bracketed label or a section heading by its name", () => {
    const text =
      "Done.\n[CONTEXT BUDGET — 94% of ~32,000 tokens] is what the page shows.\n\nCorrections\n- one";
    expect(sanitizeUserVisibleAssistantText(text)).toBe(text);
  });

  it("strips leading system-reminder control from mixed assistant answers", () => {
    const cleaned = sanitizeUserVisibleAssistantText(
      "<system-reminder>\nA missing tool family is a loading step, not a limitation.\n</system-reminder>\n\nIch verdrahte jetzt Select All und die Suche."
    );
    expect(cleaned).toBe("Ich verdrahte jetzt Select All und die Suche.");
  });
});
