import { writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import { CheckpointManager } from "./checkpoint-manager.js";
import { recentCheckpointWrites } from "./checkpoint-recent-writes.js";

describe("recentCheckpointWrites", () => {
  it("names what the running and the previous run wrote, one row per path", async () => {
    const root = await makeTempDir("mokun-recent-writes-");
    for (const name of ["a.txt", "b.txt", "c.txt"]) await writeFile(path.join(root, name), name);
    const manager = new CheckpointManager(root, "sess-a");
    expect(recentCheckpointWrites(manager)).toBeNull();

    const write = async (name: string): Promise<void> => {
      manager.recordBeforeWrite(name);
      await writeFile(path.join(root, name), `${name} changed`);
      manager.recordAfterWrite(name);
    };
    manager.beginRun("oldest");
    await write("c.txt");
    manager.beginRun("previous");
    await write("a.txt");
    manager.beginRun("running");
    await write("b.txt");
    await write("a.txt");

    const writes = recentCheckpointWrites(manager);
    expect(writes?.files.sort()).toEqual(["a.txt", "b.txt"]);
    expect(writes?.since).toBeLessThanOrEqual(Date.now());
  });

  it("never shows another conversation's runs", async () => {
    const root = await makeTempDir("mokun-recent-writes-");
    await writeFile(path.join(root, "a.txt"), "a");
    const other = new CheckpointManager(root, "sess-other");
    other.beginRun("theirs");
    other.recordBeforeWrite("a.txt");
    await writeFile(path.join(root, "a.txt"), "a2");
    other.recordAfterWrite("a.txt");

    const mine = new CheckpointManager(root, "sess-mine");
    mine.beginRun("mine");
    expect(recentCheckpointWrites(mine)).toBeNull();
  });
});
