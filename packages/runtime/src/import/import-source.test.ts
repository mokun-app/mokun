import fs from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import { readImportPaths } from "./import-source.js";

describe("the file cap of one source", () => {
  it("counts the text files it leaves out", () => {
    const dir = makeTempDirSync("mokun-import-cap-");
    fs.mkdirSync(path.join(dir, "more"));
    for (let i = 0; i < 5_002; i += 1) {
      fs.writeFileSync(path.join(dir, i < 5_001 ? "" : "more", `note-${i}.txt`), "x");
    }

    const read = readImportPaths([dir]);

    expect(read.files).toHaveLength(5_000);
    expect(read.unreadable).toBe(2);
  });
});
