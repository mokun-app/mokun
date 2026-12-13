// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import type { ChatStore } from "../application/chat-store.js";
import { describe, expect, it, vi } from "vitest";

import { recordingClock } from "../test/recording-moment-clock.js";
import { useDesignActionGate, useDesignDraft } from "./use-design-live-views.js";

describe("useDesignActionGate", () => {
  it("ends the select mode and flushes the editors when the gate closes, and not before", () => {
    const select = {
      stop: vi.fn(),
      adoptPicked: vi.fn(),
      refuse: vi.fn(),
      selectionEmptied: vi.fn(),
      deselected: vi.fn(),
      selection: null
    };
    const edits = {
      end: vi.fn(async () => true),
      endEditing: vi.fn(async () => true),
      beginEdit: vi.fn(),
      retarget: vi.fn()
    };
    const { result, rerender } = renderHook(
      ({ blocked }) => useDesignActionGate(blocked, select, edits),
      {
        initialProps: { blocked: false }
      }
    );
    expect(select.stop).not.toHaveBeenCalled();
    expect(edits.end).not.toHaveBeenCalled();
    result.current.refuse("shadow");
    expect(select.refuse).toHaveBeenCalledWith("shadow");
    result.current.adoptPicked({ collecting: true } as never);
    expect(select.adoptPicked).toHaveBeenCalledWith({ collecting: true });
    select.adoptPicked.mockClear();

    // An earlier version comes on screen (or a draft starts).
    rerender({ blocked: true });
    expect(select.stop).toHaveBeenCalledTimes(1);
    expect(edits.end).toHaveBeenCalledTimes(1);
    // A pick the frame still reports is dropped while the gate is closed.
    result.current.adoptPicked({} as never);
    result.current.refuse("frame");
    expect(select.adoptPicked).not.toHaveBeenCalled();
    expect(select.refuse).toHaveBeenCalledTimes(1);

    // Back on the current page nothing is re-armed.
    rerender({ blocked: false });
    expect(select.stop).toHaveBeenCalledTimes(1);
    expect(edits.end).toHaveBeenCalledTimes(1);
  });
});

describe("useDesignDraft", () => {
  const draftStep = (ref: string, revision: number) => ({
    id: ref,
    phase: "running",
    designDraft: { ref, revision, startedAt: 1 }
  });
  const store = (steps: unknown[], messages: unknown[]) => {
    const view = { focusedSessionId: "s1", stream: { liveTurn: { steps }, messages } };
    return {
      getSnapshot: () => view,
      subscribe: () => () => undefined
    } as unknown as ChatStore;
  };
  const child = (...steps: unknown[]) => ({
    id: "run",
    order: 2,
    role: "system",
    subAgentRun: { agentId: "a", status: "running", steps }
  });

  it("follows a direction page a sub-agent is writing, the shown page's own draft first", () => {
    const chatStore = store(
      [],
      [child(draftStep("artifacts/dir/a.html", 1), draftStep("artifacts/dir/b.html", 4))]
    );
    const draft = (shown: string | null) =>
      renderHook(() => useDesignDraft(chatStore, true, shown)).result.current;
    expect(draft("artifacts/dir/a.html")).toEqual({
      sessionId: "s1",
      ref: "artifacts/dir/a.html",
      revision: 1
    });
    expect(draft("artifacts/dir/b.html")?.revision).toBe(4);
    expect(draft("artifacts/other/x.html")?.ref).toBe("artifacts/dir/b.html");
  });

  it("prefers the parent's own write when the shown page is not being written", () => {
    const chatStore = store(
      [draftStep("artifacts/new/new.html", 2)],
      [child(draftStep("artifacts/dir/a.html", 1))]
    );
    const { result } = renderHook(() => useDesignDraft(chatStore, true, "artifacts/x/x.html"));
    expect(result.current?.ref).toBe("artifacts/new/new.html");
  });

  it("has none while inactive or without a chat", () => {
    const chatStore = store([draftStep("artifacts/new/new.html", 2)], []);
    expect(renderHook(() => useDesignDraft(chatStore, false)).result.current).toBeNull();
  });

  it("times the first revision of a draft until the frame shows it, then each one that waits on its own", () => {
    const timing = recordingClock();
    let revision = 1;
    const view = () => ({
      focusedSessionId: "s1",
      stream: { liveTurn: { steps: [draftStep("a.html", revision)] }, messages: [] }
    });
    const chatStore = {
      getSnapshot: view,
      subscribe: () => () => undefined
    } as unknown as ChatStore;
    const { rerender } = renderHook(() => useDesignDraft(chatStore, true, "a.html", timing.clock));
    // A second revision while the first waits shares its paint.
    revision = 2;
    rerender();
    timing.paint("s1/a.html");
    expect(timing.sent.map((entry) => entry.report)).toMatchObject([
      { moment: "draft_painted", variant: "first", outcome: "ok" }
    ]);

    revision = 3;
    rerender();
    timing.paint("s1/a.html");
    expect(timing.sent.map((entry) => entry.report.variant)).toEqual(["first", "revision"]);
  });
});
