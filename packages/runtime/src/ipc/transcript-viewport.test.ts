import { describe, expect, it, vi } from "vitest";
import {
  applyTranscriptViewport,
  fitStateFrameToSocketBudget,
  selectOlderMessagePage,
  WIRE_MESSAGE_VIEWPORT
} from "./transcript-viewport.js";
import { WIRE_VIEWPORT_BYTE_BUDGET } from "./turn-fidelity-plane.js";

function msg(order: number) {
  return { id: `m${order}`, order, role: "user" as const, text: `${order}`, createdAt: order };
}

describe("transcript-viewport", () => {
  it("passes through short transcripts", () => {
    const messages = [msg(1), msg(2)];
    expect(applyTranscriptViewport(messages)).toEqual({
      messages,
      olderAvailable: false
    });
  });

  it("windows long transcripts to the recent tail", () => {
    const messages = Array.from({ length: WIRE_MESSAGE_VIEWPORT + 40 }, (_, i) => msg(i + 1));
    const { messages: windowed, olderAvailable } = applyTranscriptViewport(messages);
    expect(olderAvailable).toBe(true);
    expect(windowed).toHaveLength(WIRE_MESSAGE_VIEWPORT);
    expect(windowed[0]?.order).toBe(41);
  });

  it("drops the oldest rows when the recent tail exceeds the byte budget", () => {
    const fat = (order: number) => ({
      ...msg(order),
      text: "x".repeat(8_000)
    });
    const messages = [fat(1), fat(2), fat(3)];
    const fitted = applyTranscriptViewport(messages, WIRE_MESSAGE_VIEWPORT, 9_000);
    expect(fitted.olderAvailable).toBe(true);
    expect(fitted.messages.map((message) => message.order)).toEqual([3]);
    expect(
      applyTranscriptViewport(messages, WIRE_MESSAGE_VIEWPORT, WIRE_VIEWPORT_BYTE_BUDGET).messages
    ).toHaveLength(3);
  });

  it("selects an older page before projection and reports availability", () => {
    const messages = Array.from({ length: 6 }, (_, index) => msg(index + 1));
    const selected = selectOlderMessagePage(messages, 6, 2);
    expect(selected.messages.map((message) => message.order)).toEqual([4, 5]);
    expect(selected.olderAvailable).toBe(true);
    expect(selectOlderMessagePage(messages, 3, 2)).toEqual({
      messages: messages.slice(0, 2),
      olderAvailable: false
    });
  });

  it("keeps correct pages for duplicate and unsorted order values", () => {
    const duplicates = [msg(1), msg(2), msg(2), msg(4)];
    expect(selectOlderMessagePage(duplicates, 4, 2)).toEqual({
      messages: duplicates.slice(1, 3),
      olderAvailable: true
    });

    const unsorted = [msg(1), msg(5), msg(2), msg(4)];
    expect(selectOlderMessagePage(unsorted, 5, 2)).toEqual({
      messages: [unsorted[2]!, unsorted[3]!],
      olderAvailable: true
    });
  });
});

describe("fitStateFrameToSocketBudget", () => {
  const frame = (messages: unknown[]) => ({
    messages,
    transcriptOlderAvailable: false,
    sessionId: "s1"
  });
  const serialize = (snapshot: ReturnType<typeof frame>) =>
    JSON.stringify({ type: "state", data: snapshot });

  it("returns the frame untouched when it already fits", () => {
    const snapshot = frame([msg(1), msg(2)]);
    const fitted = fitStateFrameToSocketBudget(snapshot, serialize, 10_000);
    expect(fitted.snapshot).toBe(snapshot);
    expect(fitted.json).toBe(serialize(snapshot));
  });

  it("shrinks the transcript until the frame fits and marks older available", () => {
    const fat = (order: number) => ({ ...msg(order), text: "x".repeat(4_000) });
    const snapshot = frame(Array.from({ length: 8 }, (_, i) => fat(i + 1)));
    const fitted = fitStateFrameToSocketBudget(snapshot, serialize, 10_000);

    expect(Buffer.byteLength(fitted.json, "utf8")).toBeLessThanOrEqual(10_000);
    expect(fitted.snapshot.transcriptOlderAvailable).toBe(true);
    expect(fitted.snapshot.messages.length).toBeGreaterThan(0);
    expect(fitted.snapshot.messages.length).toBeLessThan(8);
    // Newest rows survive — the client pages older history back on demand.
    expect(fitted.snapshot.messages.at(-1)).toEqual(fat(8));
    // Non-transcript fields stay untouched.
    expect(fitted.snapshot.sessionId).toBe("s1");
  });

  it("ships the newest row alone when it is over the budget, and says so once", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const fat = { ...msg(3), text: "x".repeat(20_000) };
      const snapshot = frame([msg(1), msg(2), fat]);
      const fitted = fitStateFrameToSocketBudget(snapshot, serialize, 1_000);
      expect(fitted.snapshot.messages).toEqual([fat]);
      expect(fitted.snapshot.transcriptOlderAvailable).toBe(true);
      expect(fitted.json).toBe(serialize(fitted.snapshot));
      expect(Buffer.byteLength(fitted.json, "utf8")).toBeGreaterThan(1_000);

      fitStateFrameToSocketBudget(snapshot, serialize, 1_000);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]?.[0]).toContain("socket budget");
    } finally {
      warn.mockRestore();
    }
  });

  it("never replaces a single over-budget row with an empty window", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const fat = { ...msg(1), text: "x".repeat(20_000) };
      const snapshot = frame([fat]);
      const fitted = fitStateFrameToSocketBudget(snapshot, serialize, 1_000);
      expect(fitted.snapshot).toBe(snapshot);
      expect(fitted.snapshot.messages).toEqual([fat]);
    } finally {
      warn.mockRestore();
    }
  });
});
