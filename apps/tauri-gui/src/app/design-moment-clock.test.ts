// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DESIGN_FRAME_READY_TIMEOUT_MS } from "../domain/design-frame-url.js";
import {
  createDesignMomentClock,
  useDesignMoments,
  type DesignMomentReport
} from "./design-moment-clock.js";

function setup(live: string | null = "s1") {
  let now = 1_000;
  let chat = live;
  const sent: Array<{ sessionId: string; report: DesignMomentReport }> = [];
  const clock = createDesignMomentClock({
    live: () => chat,
    now: () => now,
    send: (sessionId, report) => sent.push({ sessionId, report }),
    patience: 500
  });
  return {
    clock,
    sent,
    advance: (ms: number) => void (now += ms),
    showChat: (id: string | null) => void (chat = id)
  };
}

const start = { sessionId: "s1", scope: "s1/a.html", variant: "undo" };

afterEach(() => vi.useRealTimers());

describe("createDesignMomentClock", () => {
  it("reports a moment once, at the next paint of a load opened after it began", () => {
    const { clock, sent, advance } = setup();
    clock.begin("history_painted", start);
    advance(120);
    clock.painted({ openedAt: 1_050, scope: "s1/a.html" });
    clock.painted({ openedAt: 1_100, scope: "s1/a.html" });
    expect(sent).toEqual([
      {
        sessionId: "s1",
        report: { moment: "history_painted", durationMs: 120, outcome: "ok", variant: "undo" }
      }
    ]);
  });

  it("ignores the paint of a load that was opened before the action, or of another page", () => {
    const { clock, sent } = setup();
    clock.begin("edit_painted", { sessionId: "s1", scope: "s1/a.html" });
    clock.painted({ openedAt: 999, scope: "s1/a.html" });
    clock.painted({ openedAt: 1_500, scope: "s1/b.html" });
    expect(sent).toEqual([]);
    clock.painted({ openedAt: 1_500, scope: "s1/a.html" });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.report.variant).toBeUndefined();
  });

  it("reports one paint for every moment of the page that was waiting", () => {
    const { clock, sent } = setup();
    clock.begin("edit_painted", { sessionId: "s1", scope: "s1/a.html", variant: "style" });
    clock.begin("edit_painted", { sessionId: "s1", scope: "s1/a.html", variant: "reorder" });
    clock.painted({ openedAt: 2_000, scope: "s1/a.html" });
    expect(sent.map((entry) => entry.report.variant)).toEqual(["style", "reorder"]);
  });

  it("is silent for a chat that is not the displayed one, when it begins or when it ends", () => {
    const { clock, sent, showChat } = setup();
    expect(clock.begin("edit_painted", { sessionId: "s2", scope: "s2/a.html" })).toBeNull();
    clock.begin("edit_painted", start);
    showChat("s2");
    clock.painted({ openedAt: 2_000, scope: "s1/a.html" });
    expect(sent).toEqual([]);
  });

  it("reports failed when the ticket says so, and is silent once dropped", () => {
    const { clock, sent, advance } = setup();
    const refused = clock.begin("edit_painted", start);
    advance(40);
    refused?.failed();
    refused?.failed();
    clock.begin("refine_painted", start)?.drop();
    clock.painted({ openedAt: 2_000, scope: start.scope });
    expect(sent).toEqual([
      {
        sessionId: "s1",
        report: { moment: "edit_painted", durationMs: 40, outcome: "failed", variant: "undo" }
      }
    ]);
  });

  it("reports failed when nothing painted within the patience, and not twice", () => {
    vi.useFakeTimers();
    const { clock, sent, advance } = setup();
    clock.begin("history_painted", start);
    advance(500);
    vi.advanceTimersByTime(500);
    expect(sent.map((entry) => entry.report.outcome)).toEqual(["failed"]);
    expect(sent[0]?.report.durationMs).toBe(500);
    clock.painted({ openedAt: 5_000, scope: start.scope });
    expect(sent).toHaveLength(1);
  });

  it("waits for the paint already waiting when a coalescing moment begins again", () => {
    const { clock, sent } = setup();
    const draft = { sessionId: "s1", scope: "s1/a.html", coalesce: true };
    expect(clock.begin("draft_painted", draft)).not.toBeNull();
    expect(clock.begin("draft_painted", draft)).toBeNull();
    clock.painted({ openedAt: 2_000, scope: "s1/a.html" });
    expect(sent).toHaveLength(1);
    expect(clock.begin("draft_painted", draft)).not.toBeNull();
  });

  it("drops what waits on reset", () => {
    const { clock, sent } = setup();
    clock.begin("edit_painted", start);
    clock.reset();
    clock.painted({ openedAt: 2_000, scope: start.scope });
    expect(sent).toEqual([]);
  });
});

describe("useDesignMoments", () => {
  it("sends reportDesignTiming in the displayed chat without waiting for it, and swallows a failure", async () => {
    const executeRaw = vi.fn(async () => {
      throw new Error("offline");
    });
    const { result } = renderHook(() => useDesignMoments({ executeRaw } as never, "s1"));
    result.current.begin("edit_painted", { sessionId: "s1", scope: "s1/a.html", variant: "style" });
    result.current.painted({ openedAt: performance.now() + 1_000, scope: "s1/a.html" });
    expect(executeRaw).toHaveBeenCalledTimes(1);
    const [method, params, options] = executeRaw.mock.calls[0] as unknown as [
      string,
      Record<string, unknown>,
      unknown
    ];
    expect(method).toBe("reportDesignTiming");
    expect(params).toMatchObject({ moment: "edit_painted", variant: "style", outcome: "ok" });
    expect(Number.isInteger(params.durationMs)).toBe(true);
    expect(options).toEqual({ sessionId: "s1" });
    await Promise.resolve();
  });

  it("gives a result the frame's own wait for a page to show before it is failed", () => {
    vi.useFakeTimers();
    const executeRaw = vi.fn(async () => ({ kind: "ok" as const, result: { success: true } }));
    const { result } = renderHook(() => useDesignMoments({ executeRaw } as never, "s1"));
    result.current.begin("history_painted", { sessionId: "s1", scope: "s1/a.html" });
    vi.advanceTimersByTime(DESIGN_FRAME_READY_TIMEOUT_MS - 1);
    expect(executeRaw).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(executeRaw).toHaveBeenCalledWith(
      "reportDesignTiming",
      expect.objectContaining({ moment: "history_painted", outcome: "failed" }),
      { sessionId: "s1" }
    );
  });
});
