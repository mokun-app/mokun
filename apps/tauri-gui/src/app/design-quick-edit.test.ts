import { describe, expect, it, vi } from "vitest";
import { quickEditIds, readQuickEditOutcome, requestQuickEdit } from "./design-quick-edit.js";

describe("readQuickEditOutcome", () => {
  it("is applied when the fast lane wrote it", () => {
    expect(
      readQuickEditOutcome({
        kind: "ok",
        result: { success: true, fellBack: false, edits: 2, modifiedAtMs: 5 }
      })
    ).toEqual({ kind: "applied", edits: 2 });
  });

  it("is sent when the runtime fell back to an ordinary turn", () => {
    expect(
      readQuickEditOutcome({ kind: "ok", result: { success: true, fellBack: true, queued: true } })
    ).toEqual({ kind: "sent" });
  });

  it("fails with the runtime's words, the transport's, or ours", () => {
    expect(
      readQuickEditOutcome({ kind: "ok", result: { success: false, error: "Not now." } })
    ).toEqual({ kind: "failed", reason: "Not now." });
    expect(readQuickEditOutcome({ kind: "timeout", message: "Timed out." })).toEqual({
      kind: "failed",
      reason: "Timed out."
    });
    expect(readQuickEditOutcome({ kind: "ok", result: null })).toMatchObject({ kind: "failed" });
  });
});

describe("requestQuickEdit", () => {
  const request = {
    page: { sessionId: "s1", ref: "artifacts/a/a.html" },
    elements: [{ tag: "h1" }],
    message: "bolder",
    view: undefined,
    surface: "canvas" as const,
    clientMessageId: "id-1"
  };

  it("names the page, the picks and the surface, in the page's chat", async () => {
    const executeRaw = vi.fn(async () => ({
      kind: "ok" as const,
      result: { success: true, fellBack: false, edits: 1 }
    }));
    await expect(requestQuickEdit({ executeRaw } as never, request)).resolves.toEqual({
      kind: "applied",
      edits: 1
    });
    expect(executeRaw).toHaveBeenCalledWith(
      "requestDesignAction",
      {
        kind: "quickEdit",
        ref: "artifacts/a/a.html",
        elements: [{ tag: "h1" }],
        message: "bolder",
        surface: "canvas",
        clientMessageId: "id-1"
      },
      { sessionId: "s1" }
    );
  });

  it("turns a throw into a failure", async () => {
    const executeRaw = vi.fn(async () => {
      throw new Error("socket closed");
    });
    await expect(requestQuickEdit({ executeRaw } as never, request)).resolves.toEqual({
      kind: "failed",
      reason: "socket closed"
    });
  });
});

describe("quickEditIds", () => {
  it("keeps one id for the same sentence on the same selection until it lands", () => {
    const ids = quickEditIds();
    const a = { page: { sessionId: "s", ref: "a.html" }, elements: [1], message: "x" };
    const first = ids.idFor(a);
    expect(ids.idFor(a)).toBe(first);
    expect(ids.idFor({ ...a, message: "y" })).not.toBe(first);
    ids.landed(a);
    expect(ids.idFor(a)).not.toBe(first);
  });
});
