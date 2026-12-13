import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

import {
  installTempDirTracker,
  makeTempDir,
  makeTempDirSync,
  removeTempDirSync
} from "./temp-dir.js";

// Tests in this file run in order and observe the root Vitest setup
// (scripts/test/temp-dir-setup.mjs + vitest-global-setup.mjs).
describe("test temp dirs", () => {
  let fileScopedDir = "";
  let testScopedDir = "";

  beforeAll(() => {
    fileScopedDir = makeTempDirSync("mokun-temp-dir-file-");
  });

  it("creates dirs inside the per-run TMPDIR of this vitest run", async () => {
    testScopedDir = await makeTempDir("mokun-temp-dir-test-");
    expect(existsSync(testScopedDir)).toBe(true);
    expect(path.dirname(testScopedDir)).toBe(os.tmpdir());
    expect(path.basename(os.tmpdir())).toMatch(/^mokun-vitest-run-\d+-/);
  });

  it("removes a dir when the test that created it finishes, keeps beforeAll dirs", () => {
    expect(testScopedDir).not.toBe("");
    expect(existsSync(testScopedDir)).toBe(false);
    expect(existsSync(fileScopedDir)).toBe(true);
  });

  it("hands every created dir to the installed tracker", async () => {
    const tracked: string[] = [];
    const previous = installTempDirTracker({ track: (dir) => tracked.push(dir) });
    try {
      const syncDir = makeTempDirSync();
      const asyncDir = await makeTempDir("mokun-temp-dir-custom-");
      expect(tracked).toEqual([syncDir, asyncDir]);
      expect(path.basename(asyncDir)).toMatch(/^mokun-temp-dir-custom-/);
      for (const dir of tracked) removeTempDirSync(dir);
    } finally {
      installTempDirTracker(previous);
    }
  });
});
