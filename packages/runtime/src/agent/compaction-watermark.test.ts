import { describe, expect, it } from "vitest";
import { CompactionWatermark, messageIdentity } from "./compaction-watermark.js";

describe("CompactionWatermark", () => {
  it("replays summarized decisions and invalidates on rewrite", () => {
    const wm = new CompactionWatermark();
    const msg = { role: "user" as const, content: "hello" };
    wm.recordSummary("summary text", 0, msg);
    expect(wm.decisionAt(0)).toEqual({ summarized: "summary text" });

    wm.validate([{ role: "user", content: "hello" }]);
    expect(wm.decisionAt(0)).toEqual({ summarized: "summary text" });

    wm.validate([{ role: "user", content: "changed" }]);
    expect(wm.decisionAt(0)).toBeUndefined();
  });

  it("does not overwrite summarize with verbatim", () => {
    const wm = new CompactionWatermark();
    const msg = { role: "assistant" as const, content: "done" };
    wm.recordSummary("s", 1, msg);
    wm.recordVerbatim(1, msg);
    expect(wm.decisionAt(1)).toEqual({ summarized: "s" });
  });

  it("fingerprints compaction regions deterministically", () => {
    const messages = [
      { role: "user" as const, content: "a" },
      { role: "assistant" as const, content: "b" }
    ];
    const fp1 = CompactionWatermark.regionFingerprint(messages, 0, 2);
    const fp2 = CompactionWatermark.regionFingerprint(messages, 0, 2);
    expect(fp1).toBe(fp2);
    expect(messageIdentity(messages[0]!)).toContain("user|");
  });
});
