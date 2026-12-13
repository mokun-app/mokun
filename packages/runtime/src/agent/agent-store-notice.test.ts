import { describe, expect, it } from "vitest";

import { AgentStore } from "./agent-store.js";

describe("system notices carry a language-free kind", () => {
  it("stores kind, args and audience, with the text rendered from them in the base language", () => {
    const store = new AgentStore();
    store.applyNotice("run_failed", { errorKind: "quota_exhausted", detail: "quota exceeded" });
    store.applyNotice("compaction_failed", { error: "busy" }, "control");
    store.applyNotice("resuming", {}, "control");
    const [failed, compaction, resuming] = store.getState().messages;
    expect(failed).toMatchObject({
      role: "system",
      text: "Error: quota exceeded",
      noticeKind: "run_failed",
      noticeArgs: { errorKind: "quota_exhausted", detail: "quota exceeded" }
    });
    expect(failed?.audience).toBeUndefined();
    expect(compaction).toMatchObject({
      text: "Compaction failed: busy",
      noticeKind: "compaction_failed",
      audience: "control"
    });
    expect(resuming).toMatchObject({ text: "↻ Resuming task…", noticeKind: "resuming" });
    expect(resuming?.noticeArgs).toBeUndefined();
  });

  it("keeps the plain audience form for messages without a kind", () => {
    const store = new AgentStore();
    store.applySystemMessage("harness note", "control");
    const [note] = store.getState().messages;
    expect(note?.audience).toBe("control");
    expect(note?.noticeKind).toBeUndefined();
  });
});
