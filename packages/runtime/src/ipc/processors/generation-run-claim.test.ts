import { describe, expect, it } from "vitest";
import { rejectRunElsewhere } from "./generation-run-claim.js";

describe("rejectRunElsewhere", () => {
  it("refuses a send only while another process runs the chat", () => {
    expect(rejectRunElsewhere({ claimForRun: () => false })).toMatchObject({
      success: false,
      code: "running_elsewhere",
      displayPhrases: { reason: { key: "send.refused.running_elsewhere" } }
    });
    expect(rejectRunElsewhere({ claimForRun: () => true })).toBeUndefined();
    expect(rejectRunElsewhere({})).toBeUndefined();
  });
});
