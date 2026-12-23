import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { commitPreparedTransaction } from "./batch.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("commitPreparedTransaction", () => {
  it("restores an already-committed file when a later filesystem write fails", async () => {
    const root = await makeTempDir("mokun-batch-commit-");
    const first = path.join(root, "first.ts");
    const blockedTarget = path.join(root, "blocked-target");
    await writeFile(first, "before\n", "utf8");
    await mkdir(blockedTarget);

    await expect(
      commitPreparedTransaction([
        { absPath: first, content: Buffer.from("after\n"), original: Buffer.from("before\n") },
        {
          absPath: blockedTarget,
          content: Buffer.from("new\n"),
          original: null
        }
      ])
    ).rejects.toThrow();

    await expect(readFile(first, "utf8")).resolves.toBe("before\n");
  });
});
