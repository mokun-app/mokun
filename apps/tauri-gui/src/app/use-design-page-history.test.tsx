// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { recordingClock } from "../test/recording-moment-clock.js";
import { useDesignPageHistory } from "./use-design-page-history.js";

const change = (id: string) => ({
  id,
  source: "user" as const,
  kind: "edit",
  label: `change ${id}`,
  startedAt: 1
});

type Answer = { kind: "ok"; result: unknown } | { kind: "error"; message: string };

function setup(
  options: {
    history?: unknown;
    step?: Answer;
    moments?: ReturnType<typeof recordingClock>["clock"];
    drafts?: { pending: boolean; drop: () => void };
  } = {}
) {
  const calls: Array<{ method: string; params: unknown; options: unknown }> = [];
  let history: unknown = options.history ?? {
    success: true,
    changes: [change("r2"), change("r1")],
    redo: [change("r3")],
    busy: false,
    intact: true
  };
  const chatStore = {
    executeRaw: vi.fn(async (method: string, params?: unknown, opts?: unknown) => {
      calls.push({ method, params, options: opts });
      if (method === "designPageHistory") return { kind: "ok" as const, result: history };
      return options.step ?? { kind: "ok" as const, result: { success: true, modifiedAtMs: 77 } };
    })
  };
  const onStep = vi.fn();
  const page = { sessionId: "s1", ref: "artifacts/a/a.html" };
  const hook = renderHook(
    (props: { stamp: string; paused: boolean; page: typeof page | null }) =>
      useDesignPageHistory({
        chatStore: chatStore as never,
        page: props.page,
        stamp: props.stamp,
        paused: props.paused,
        shortcut: false,
        onStep,
        moments: options.moments,
        drafts: options.drafts
      }),
    { initialProps: { stamp: "1", paused: false, page: page as typeof page | null } }
  );
  return {
    hook,
    calls,
    onStep,
    page,
    setHistory: (next: unknown) => {
      history = next;
    }
  };
}

describe("useDesignPageHistory", () => {
  it("reads the page's lists in its chat and offers the newest change each way", async () => {
    const { hook, calls } = setup();
    await waitFor(() => expect(hook.result.current.undo?.id).toBe("r2"));
    expect(hook.result.current.redo?.id).toBe("r3");
    expect(calls[0]).toEqual({
      method: "designPageHistory",
      params: { ref: "artifacts/a/a.html" },
      options: { sessionId: "s1" }
    });
    expect(hook.result.current.shortcuts).toEqual({ undo: "⌘Z", redo: "⇧⌘Z" });
  });

  it("words the start of a copied page's history from its lineage, never as a step", async () => {
    const { hook } = setup({
      history: {
        success: true,
        changes: [change("r1")],
        redo: [],
        busy: false,
        intact: true,
        start: {
          id: "copy",
          source: "user",
          kind: "copy",
          label: "",
          startedAt: 1,
          lineage: {
            source: { kind: "chat", title: "Pitch Q4" },
            target: { kind: "design", ref: "artifacts/a" },
            at: "2026-03-04T05:06:07.000Z"
          }
        }
      }
    });
    await waitFor(() => expect(hook.result.current.undo?.id).toBe("r1"));
    expect(hook.result.current.copiedFrom).toBe("Copied from your chat “Pitch Q4”");
  });

  it("has no start for a page that is no copy", async () => {
    const { hook } = setup();
    await waitFor(() => expect(hook.result.current.undo).not.toBeNull());
    expect(hook.result.current.copiedFrom).toBeNull();
  });

  it("undoes the change it shows as next, reads again, and counts the step", async () => {
    const { hook, calls, onStep, setHistory } = setup();
    await waitFor(() => expect(hook.result.current.undo).not.toBeNull());
    setHistory({ success: true, changes: [change("r1")], redo: [change("r2")], intact: true });
    act(() => hook.result.current.run("undo"));
    await waitFor(() => expect(hook.result.current.applied).toBe(1));
    expect(calls.find((call) => call.method === "undoDesignPage")).toEqual({
      method: "undoDesignPage",
      params: { ref: "artifacts/a/a.html", expectedId: "r2" },
      options: { sessionId: "s1" }
    });
    expect(onStep).toHaveBeenCalledWith(77);
    await waitFor(() => expect(hook.result.current.undo?.id).toBe("r1"));
    expect(hook.result.current.redo?.id).toBe("r2");
  });

  it("undoes the run a tag names, with that run as the change it expects, and shows a refusal as stale", async () => {
    const { hook, calls } = setup({
      step: {
        kind: "ok",
        result: { success: false, code: "stale", error: "The page changed since." }
      }
    });
    await waitFor(() => expect(hook.result.current.undo).not.toBeNull());
    act(() => hook.result.current.run("undo", "run-77"));
    await waitFor(() => expect(hook.result.current.error).toBe("The page changed since."));
    expect(calls.find((call) => call.method === "undoDesignPage")?.params).toEqual({
      ref: "artifacts/a/a.html",
      expectedId: "run-77"
    });
    expect(hook.result.current.applied).toBe(0);
  });

  it("leaves unflushed drafts alone when a tag undoes its run", async () => {
    const drop = vi.fn();
    const { hook, calls } = setup({ drafts: { pending: true, drop } });
    await waitFor(() => expect(hook.result.current.undo).not.toBeNull());
    act(() => hook.result.current.run("undo", "run-77"));
    await waitFor(() => expect(hook.result.current.applied).toBe(1));
    expect(drop).not.toHaveBeenCalled();
    expect(calls.some((call) => call.method === "undoDesignPage")).toBe(true);
  });

  it("takes unflushed drafts back with Undo instead of stepping the history, and offers it without a change to step", async () => {
    const drop = vi.fn();
    const { hook, calls } = setup({
      drafts: { pending: true, drop },
      history: { success: true, changes: [], redo: [], busy: false, intact: true }
    });
    await waitFor(() =>
      expect(calls.some((call) => call.method === "designPageHistory")).toBe(true)
    );
    expect(hook.result.current.draftsPending).toBe(true);
    expect(hook.result.current.undo).toBeNull();
    act(() => hook.result.current.run("undo"));
    expect(drop).toHaveBeenCalledOnce();
    expect(calls.some((call) => call.method === "undoDesignPage")).toBe(false);
    expect(hook.result.current.applied).toBe(0);
  });

  it("steps the history as usual once there are no drafts", async () => {
    const drop = vi.fn();
    const { hook } = setup({ drafts: { pending: false, drop } });
    await waitFor(() => expect(hook.result.current.undo).not.toBeNull());
    act(() => hook.result.current.run("undo"));
    await waitFor(() => expect(hook.result.current.applied).toBe(1));
    expect(drop).not.toHaveBeenCalled();
  });

  it("redoes the change undone last", async () => {
    const { hook, calls } = setup();
    await waitFor(() => expect(hook.result.current.redo).not.toBeNull());
    act(() => hook.result.current.run("redo"));
    await waitFor(() => expect(hook.result.current.applied).toBe(1));
    expect(calls.find((call) => call.method === "redoDesignPage")?.params).toEqual({
      ref: "artifacts/a/a.html",
      expectedId: "r3"
    });
  });

  it("offers nothing while the chat runs, the page left its history, or the verbs wait", async () => {
    const busy = setup({
      history: { success: true, changes: [change("r1")], redo: [], busy: true, intact: true }
    });
    await waitFor(() => expect(busy.calls).toHaveLength(1));
    await Promise.resolve();
    expect(busy.hook.result.current.undo).toBeNull();

    const foreign = setup({
      history: { success: true, changes: [change("r1")], redo: [], intact: false }
    });
    await waitFor(() => expect(foreign.calls).toHaveLength(1));
    expect(foreign.hook.result.current.undo).toBeNull();

    const waiting = setup();
    await waitFor(() => expect(waiting.hook.result.current.undo).not.toBeNull());
    waiting.hook.rerender({ stamp: "1", paused: true, page: waiting.page });
    expect(waiting.hook.result.current.undo).toBeNull();
    act(() => waiting.hook.result.current.run("undo"));
    expect(waiting.calls.some((call) => call.method === "undoDesignPage")).toBe(false);
  });

  it("shows the runtime's refusal and reads the lists again when it says they are out of date", async () => {
    const { hook, calls } = setup({
      step: {
        kind: "ok",
        result: { success: false, code: "stale", error: "The page changed outside its history." }
      }
    });
    await waitFor(() => expect(hook.result.current.undo).not.toBeNull());
    act(() => hook.result.current.run("undo"));
    await waitFor(() =>
      expect(hook.result.current.error).toBe("The page changed outside its history.")
    );
    expect(hook.result.current.applied).toBe(0);
    await waitFor(() =>
      expect(calls.filter((call) => call.method === "designPageHistory")).toHaveLength(2)
    );
    act(() => hook.result.current.dismissError());
    expect(hook.result.current.error).toBeNull();
  });

  it("reads the lists again whenever the page may have changed, and drops them with the page", async () => {
    const { hook, calls, page } = setup();
    await waitFor(() => expect(hook.result.current.undo).not.toBeNull());
    hook.rerender({ stamp: "2", paused: false, page });
    await waitFor(() =>
      expect(calls.filter((call) => call.method === "designPageHistory")).toHaveLength(2)
    );
    hook.rerender({ stamp: "2", paused: false, page: { ...page, ref: "artifacts/b/b.html" } });
    expect(hook.result.current.undo).toBeNull();
    hook.rerender({ stamp: "2", paused: false, page: null });
    expect(hook.result.current.undo).toBeNull();
  });

  it("times a step from the request until the page shows again, named by its direction", async () => {
    const timing = recordingClock();
    const { hook } = setup({ moments: timing.clock });
    await waitFor(() => expect(hook.result.current.redo).not.toBeNull());
    act(() => hook.result.current.run("redo"));
    await waitFor(() => expect(hook.result.current.applied).toBe(1));
    expect(timing.sent).toEqual([]);
    timing.paint("s1/artifacts/a/a.html");
    expect(timing.sent).toEqual([
      {
        sessionId: "s1",
        report: { moment: "history_painted", durationMs: 25, outcome: "ok", variant: "redo" }
      }
    ]);
  });

  it("reports a refused step as never painted", async () => {
    const timing = recordingClock();
    const { hook } = setup({
      moments: timing.clock,
      step: { kind: "ok", result: { success: false, code: "stale", error: "Out of date." } }
    });
    await waitFor(() => expect(hook.result.current.undo).not.toBeNull());
    act(() => hook.result.current.run("undo"));
    await waitFor(() => expect(hook.result.current.error).toBe("Out of date."));
    expect(timing.sent.map((entry) => entry.report)).toMatchObject([
      { moment: "history_painted", variant: "undo", outcome: "failed" }
    ]);
  });
});
