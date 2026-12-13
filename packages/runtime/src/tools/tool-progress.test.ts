import { afterEach, describe, expect, it, vi } from "vitest";

import {
  progressHostLabel,
  reportToolProgress,
  runWithToolProgress,
  type ToolProgressUpdate
} from "./tool-progress.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("tool progress scope", () => {
  it("is a no-op outside a tool call", () => {
    expect(() => reportToolProgress({ activity: "nobody listens" })).not.toThrow();
  });

  it("routes reports to the sink of the call they run in, across awaits", async () => {
    const seen: Array<[string, ToolProgressUpdate]> = [];
    const run = (id: string, delayMs: number) =>
      runWithToolProgress(
        (update) => seen.push([id, update]),
        async () => {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          reportToolProgress({ activity: `from ${id}` });
        }
      );
    await Promise.all([run("a", 10), run("b", 1)]);
    expect(seen).toEqual([
      ["b", { activity: "from b" }],
      ["a", { activity: "from a" }]
    ]);
  });

  it("never lets a failing sink fail the tool", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const result = runWithToolProgress(
      () => {
        throw new Error("sink down");
      },
      () => {
        reportToolProgress({ activity: "x" });
        return "tool result";
      }
    );
    expect(result).toBe("tool result");
  });

  it("labels pages by host without www", () => {
    expect(progressHostLabel("https://www.pitchfork.com/reviews/x")).toBe("pitchfork.com");
    expect(progressHostLabel("not a url")).toBe("not a url");
  });
});
