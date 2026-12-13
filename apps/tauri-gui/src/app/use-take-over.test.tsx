// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useTakeOver } from "./use-take-over.js";

type Answer = { kind: "ok"; result: unknown } | { kind: "error"; message: string };

const PREVIEW = {
  success: true,
  changes: [{ id: "b", side: "both", action: "changed", tag: "h1", text: "Hi" }],
  counts: { theirs: 0, ours: 0, both: 1 },
  conflicts: true,
  modifiedAtMs: 9
};

function setup(answer: Answer) {
  const calls: Array<{ method: string; params: unknown; options: unknown }> = [];
  const chatStore = {
    executeRaw: vi.fn(async (method: string, params?: unknown, options?: unknown) => {
      calls.push({ method, params, options });
      return method === "previewTakeOver" ? { kind: "ok" as const, result: PREVIEW } : answer;
    })
  };
  const openPage = vi.fn();
  const hook = renderHook(() => useTakeOver(chatStore as never));
  act(() => hook.result.current.open({ sessionId: "s1", ref: "p.html", from: "From", openPage }));
  return { hook, calls, openPage };
}

describe("useTakeOver", () => {
  it("reads the preview of the page in its chat", async () => {
    const { hook, calls } = setup({ kind: "ok", result: { success: true } });
    expect(hook.result.current.phase.kind).toBe("loading");
    await waitFor(() => expect(hook.result.current.phase.kind).toBe("ready"));
    expect(calls[0]).toEqual({
      method: "previewTakeOver",
      params: { ref: "p.html" },
      options: { sessionId: "s1" }
    });
  });

  it("answers Yours with the page's baseline and closes when it landed", async () => {
    const { hook, calls, openPage } = setup({ kind: "ok", result: { success: true } });
    await waitFor(() => expect(hook.result.current.phase.kind).toBe("ready"));
    act(() => hook.result.current.answer("ours"));
    await waitFor(() => expect(hook.result.current.request).toBeNull());
    expect(calls[1]).toEqual({
      method: "takeOver",
      params: { ref: "p.html", choice: "ours", expectedModifiedAtMs: 9 },
      options: { sessionId: "s1" }
    });
    expect(openPage).not.toHaveBeenCalled();
  });

  it("opens the variant Keep both wrote", async () => {
    const { hook, openPage } = setup({
      kind: "ok",
      result: { success: true, variantRef: "artifacts/a/v2.html" }
    });
    await waitFor(() => expect(hook.result.current.phase.kind).toBe("ready"));
    act(() => hook.result.current.answer("both"));
    await waitFor(() => expect(openPage).toHaveBeenCalledWith("artifacts/a/v2.html"));
    expect(hook.result.current.request).toBeNull();
  });

  it("keeps the sheet open with the runtime's phrase when the answer is refused", async () => {
    const { hook } = setup({
      kind: "ok",
      result: { success: false, code: "stale", error: "This page changed since you opened it." }
    });
    await waitFor(() => expect(hook.result.current.phase.kind).toBe("ready"));
    act(() => hook.result.current.pick("b", "ours"));
    act(() => hook.result.current.answer("theirs"));
    await waitFor(() => {
      const phase = hook.result.current.phase;
      expect(phase.kind === "ready" && phase.error).toBe("This page changed since you opened it.");
    });
    expect(hook.result.current.request).not.toBeNull();
    const phase = hook.result.current.phase;
    expect(phase.kind === "ready" && phase.picks).toEqual({ b: "ours" });
  });

  it("Not now closes without asking the runtime", async () => {
    const { hook, calls } = setup({ kind: "ok", result: { success: true } });
    await waitFor(() => expect(hook.result.current.phase.kind).toBe("ready"));
    act(() => hook.result.current.answer("notNow"));
    expect(hook.result.current.request).toBeNull();
    expect(calls.map((call) => call.method)).toEqual(["previewTakeOver"]);
  });
});
