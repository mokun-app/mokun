import { describe, expect, it } from "vitest";
import { readCompactionCheckpoint } from "./compaction-checkpoint.js";

describe("readCompactionCheckpoint digest", () => {
  it("keeps well-formed sections of a completed checkpoint", () => {
    const view = readCompactionCheckpoint({
      status: "completed",
      digest: [
        { heading: "Goal", items: ["Ship the parser"] },
        { heading: "", items: ["src/a.ts", "src/b.ts"], code: true }
      ]
    });
    expect(view?.digest).toEqual([
      { heading: "Goal", items: ["Ship the parser"] },
      { heading: "", items: ["src/a.ts", "src/b.ts"], code: true }
    ]);
  });

  it("ignores malformed entries and drops empty sections", () => {
    const view = readCompactionCheckpoint({
      status: "completed",
      digest: [
        null,
        { heading: 3, items: ["x"] },
        { heading: "Open", items: [] },
        { heading: "Open", items: ["  ", 4] },
        { heading: "Next", items: ["Run tests", 7], code: "yes" }
      ]
    });
    expect(view?.digest).toEqual([{ heading: "Next", items: ["Run tests"] }]);
  });

  it("offers no digest on a running or failed checkpoint or without sections", () => {
    const digest = [{ heading: "Goal", items: ["x"] }];
    expect(readCompactionCheckpoint({ status: "running", digest })?.digest).toBeUndefined();
    expect(readCompactionCheckpoint({ status: "failed", digest })?.digest).toBeUndefined();
    expect(readCompactionCheckpoint({ status: "completed", digest: [] })?.digest).toBeUndefined();
    expect(readCompactionCheckpoint({ status: "completed", digest: "x" })?.digest).toBeUndefined();
  });
});
