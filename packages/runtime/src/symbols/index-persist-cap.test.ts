import { describe, expect, it } from "vitest";

import { fitIndexToByteCap } from "./index-persist-cap.js";
import type { FileIndexEntry } from "./types.js";

function entryWith(symbolCount: number): FileIndexEntry {
  return {
    mtime: 1,
    size: 1,
    symbols: Array.from({ length: symbolCount }, (_, i) => ({
      n: `sym${i}`,
      t: "d" as const,
      r: [i, 0, i, 4] as [number, number, number, number]
    }))
  };
}

describe("fitIndexToByteCap", () => {
  it("keeps everything under the cap", () => {
    const files = new Map([["a.ts", entryWith(2)]]);
    expect(fitIndexToByteCap(files, 10_000)).toEqual({
      files: { "a.ts": entryWith(2) },
      dropped: []
    });
  });

  it("drops the largest files first until the payload fits", () => {
    const files = new Map([
      ["small.ts", entryWith(2)],
      ["huge.ts", entryWith(500)],
      ["mid.ts", entryWith(20)]
    ]);
    const { files: kept, dropped } = fitIndexToByteCap(files, 2_000);
    expect(dropped).toEqual(["huge.ts"]);
    expect(Object.keys(kept).sort()).toEqual(["mid.ts", "small.ts"]);
    expect(Buffer.byteLength(JSON.stringify({ version: 1, files: kept }))).toBeLessThanOrEqual(
      2_000
    );
  });
});
