import { describe, expect, it, vi } from "vitest";
import { recordingClock } from "../test/recording-moment-clock.js";
import { quickEditIds } from "./design-quick-edit.js";
import { quickEditSelection } from "./design-select-requests.js";

function run(answer: unknown, options: { current?: () => boolean } = {}) {
  const timing = recordingClock();
  const executeRaw = vi.fn(async () => answer);
  const done = quickEditSelection({
    chatStore: { executeRaw } as never,
    page: { sessionId: "s1", ref: "a.html" },
    chosen: { elements: [{ tag: "h1" }] } as never,
    sentence: "bolder",
    view: undefined,
    focusChat: undefined,
    guard: { current: options.current ?? (() => true) } as never,
    ids: quickEditIds(),
    signal: new AbortController().signal,
    moments: timing.clock
  });
  return { done, timing };
}

describe("quickEditSelection timing", () => {
  it("times an applied quick edit until the page shows it", async () => {
    const { done, timing } = run({
      kind: "ok",
      result: { success: true, fellBack: false, edits: 1 }
    });
    await done;
    expect(timing.sent).toEqual([]);
    timing.paint("s1/a.html");
    expect(timing.sent.map((entry) => entry.report)).toMatchObject([
      { moment: "refine_painted", outcome: "ok" }
    ]);
  });

  it("times nothing for a request the runtime sent as a turn", async () => {
    const { done, timing } = run({ kind: "ok", result: { success: true, fellBack: true } });
    await done;
    timing.paint("s1/a.html");
    expect(timing.sent).toEqual([]);
  });

  it("reports a failed quick edit as never painted, unless the page left", async () => {
    const failed = run({ kind: "ok", result: { success: false, error: "No." } });
    await failed.done;
    expect(failed.timing.sent.map((entry) => entry.report.outcome)).toEqual(["failed"]);

    let still = true;
    const left = run(
      { kind: "ok", result: { success: false, error: "No." } },
      { current: () => still }
    );
    still = false;
    await left.done;
    expect(left.timing.sent).toEqual([]);
  });
});
