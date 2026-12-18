import { utimesSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import { CheckpointManager } from "./checkpoint-manager.js";
import { checkpointStoreOf } from "./checkpoint-run-store.js";
import { concurrentSiblingWrites } from "./checkpoint-sibling-writes.js";

async function writeIn(manager: CheckpointManager, root: string, rel: string): Promise<void> {
  manager.recordBeforeWrite(rel);
  writeFileSync(path.join(root, rel), `${rel} by ${Math.random()}`);
  manager.recordAfterWrite(rel);
}

/** Pretend the run last changed at `at`. */
function touch(root: string, runId: string, at: number): void {
  const when = new Date(at);
  utimesSync(path.join(checkpointStoreOf(root).runDir(runId), "manifest.json"), when, when);
}

describe("concurrentSiblingWrites", () => {
  async function setup() {
    const root = await makeTempDir("mokun-sibling-writes-");
    for (const name of ["main.js", "tracker.js", "styles.css"]) {
      writeFileSync(path.join(root, name), "x");
    }
    const mine = new CheckpointManager(root, "sess-mine");
    const theirs = new CheckpointManager(root, "sess-theirs");
    return { root, mine, theirs };
  }

  it("names a file another chat wrote after this chat's run began", async () => {
    const { root, mine, theirs } = await setup();
    mine.beginRun("fix the loader");
    await writeIn(mine, root, "main.js");
    theirs.beginRun("add the tracker");
    await writeIn(theirs, root, "main.js");
    await writeIn(theirs, root, "tracker.js");

    expect(concurrentSiblingWrites(root, "sess-mine", ["main.js", "styles.css"])).toEqual([
      { path: "main.js", sessionId: "sess-theirs" }
    ]);
  });

  it("is silent for a chat that finished before this run began, and for a lone chat", async () => {
    const { root, mine, theirs } = await setup();
    theirs.beginRun("earlier");
    await writeIn(theirs, root, "main.js");
    const theirRun = theirs.currentRunId()!;
    mine.beginRun("later");
    await writeIn(mine, root, "main.js");
    const ownStart = checkpointStoreOf(root)
      .list()
      .find((run) => run.sessionId === "sess-mine")!.startedAt;
    touch(root, theirRun, ownStart - 60_000);

    expect(concurrentSiblingWrites(root, "sess-mine", ["main.js"])).toEqual([]);
    expect(concurrentSiblingWrites(root, "sess-theirs", ["tracker.js"])).toEqual([]);
    expect(concurrentSiblingWrites(root, "", ["main.js"])).toEqual([]);
  });
});
