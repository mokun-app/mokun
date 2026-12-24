import fs from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { realCallPathCandidates } from "../tools/approval/permission-path-match.js";

describe("realCallPathCandidates", () => {
  it("sees a link swapped in between two asks at once (no memo)", () => {
    const root = fs.realpathSync(makeTempDirSync("mokun-real-cand-"));
    const outside = fs.realpathSync(makeTempDirSync("mokun-real-out-"));
    const dir = path.join(root, "data").replace(/\\/g, "/");
    fs.mkdirSync(dir);
    const file = `${dir}/a.txt`;
    expect(realCallPathCandidates(file, root)).toEqual([]);
    fs.rmSync(dir, { recursive: true });
    fs.symlinkSync(outside, dir);
    expect(realCallPathCandidates(file, root)).toEqual([`${outside}/a.txt`]);
  });
});
