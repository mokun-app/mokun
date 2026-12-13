import { describe, expect, it } from "vitest";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  FileContextWatcher,
  getFileContextWatcher,
  singleSessionReadTrackers,
  stopAllFileContextWatchers,
  type SessionReadTrackers
} from "./file-context-watcher.js";
import { ReadStateTracker } from "./workspace-write/guards.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("FileContextWatcher", () => {
  it("LRU-evicts oldest watchers when the cap is exceeded", async () => {
    const dir = await makeTempDir("mokun-fcw-");
    const tracker = new ReadStateTracker();
    const watcher = new FileContextWatcher(dir, singleSessionReadTrackers(tracker), 3);

    for (let i = 0; i < 5; i++) {
      const rel = `f${i}.ts`;
      await writeFile(join(dir, rel), `export const v${i} = ${i};\n`, "utf8");
      await watcher.watchFile(rel);
    }

    expect(watcher.activeWatcherCount).toBe(3);
  });

  it("stopAllFileContextWatchers clears the module pool", async () => {
    const dir = await makeTempDir("mokun-fcw-stop-");
    const tracker = new ReadStateTracker();
    await writeFile(join(dir, "a.ts"), "export const a = 1;\n", "utf8");

    const watcher = getFileContextWatcher(dir, singleSessionReadTrackers(tracker));
    await watcher.watchFile("a.ts");
    expect(watcher.activeWatcherCount).toBe(1);

    stopAllFileContextWatchers();
    expect(watcher.activeWatcherCount).toBe(0);

    const fresh = getFileContextWatcher(dir, singleSessionReadTrackers(tracker));
    expect(fresh.activeWatcherCount).toBe(0);
  });

  it("an agent edit is external for every session except the one that wrote it", async () => {
    const dir = await makeTempDir("mokun-fcw-sessions-");
    await writeFile(join(dir, "a.ts"), "v1\n", "utf8");
    const a = new ReadStateTracker();
    const b = new ReadStateTracker();
    const sessions: SessionReadTrackers = {
      tracker: (key) => (key === "a" ? a : b),
      entries: () => [
        ["a", a],
        ["b", b]
      ]
    };
    const watcher = new FileContextWatcher(dir, sessions);
    await watcher.watchFile("a.ts");
    // chokidar needs a moment to arm before the first change is observable.
    await new Promise((resolve) => setTimeout(resolve, 300));

    watcher.notifyAgentEdit("a.ts", "a");
    await writeFile(join(dir, "a.ts"), "v2\n", "utf8");
    const abs = join(dir, "a.ts");
    for (let i = 0; i < 40 && !b.isExternallyModified(abs); i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    // b recorded nothing, so its flag survives the content check.
    expect(b.isExternallyModified(abs)).toBe(true);
    expect(a.isExternallyModified(abs)).toBe(false);
    watcher.stop();
  });
});
