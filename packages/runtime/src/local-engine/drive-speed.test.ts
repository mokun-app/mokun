import { writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { isSlowDrive, readTimeMs } from "./drive-speed.js";

afterEach(() => vi.restoreAllMocks());

function fileOf(size: number): string {
  const file = path.join(makeTempDirSync("drive-speed-"), "table.gguf");
  writeFileSync(file, Buffer.alloc(size));
  return file;
}

/** A clock on which every read takes this long. */
function reading(ms: number): void {
  let now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => (now += ms));
}

describe("drive speed", () => {
  it("tells a drive that answers slowly from one that does not", async () => {
    reading(0.15);
    expect(await isSlowDrive(fileOf(100_000), 100_000)).toBe(false);
    reading(4);
    const slow = fileOf(100_000);
    expect(await isSlowDrive(slow, 100_000)).toBe(true);
    reading(0.15);
    expect(await isSlowDrive(slow, 100_000)).toBe(true);
  });

  it("claims nothing about a file it cannot read", async () => {
    expect(await readTimeMs("/nowhere/table.gguf", 100_000)).toBeUndefined();
    expect(await readTimeMs(fileOf(10), 10)).toBeUndefined();
    expect(await isSlowDrive("/nowhere/table.gguf", 100_000)).toBe(false);
  });
});
