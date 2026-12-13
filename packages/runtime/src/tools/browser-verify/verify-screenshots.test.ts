import { execFileSync } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { saveToolScreenshot } from "./verify-screenshots.js";

describe.skipIf(process.platform === "win32")("tool screenshots", () => {
  it("are readable by their owner only and kept out of git", async () => {
    const root = await makeTempDir("mokun-shots-");
    execFileSync("git", ["init", "-q"], { cwd: root });

    const file = await saveToolScreenshot(root, new Uint8Array([1, 2, 3]));

    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect((await stat(path.dirname(file))).mode & 0o777).toBe(0o700);
    expect(await readFile(path.join(root, ".git", "info", "exclude"), "utf8")).toMatch(
      /^\.mokun\/?$/m
    );
  });
});
