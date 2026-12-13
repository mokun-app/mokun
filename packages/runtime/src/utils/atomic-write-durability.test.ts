import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import * as fsp from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

const synced = vi.hoisted(() => ({ fds: [] as number[], failNext: false }));

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return {
    ...actual,
    fsyncSync: (fd: number) => {
      if (synced.failNext) {
        synced.failNext = false;
        throw Object.assign(new Error("no space left on device"), { code: "ENOSPC" });
      }
      synced.fds.push(fd);
      actual.fsyncSync(fd);
    }
  };
});

import { writeFileAtomic, writeFileAtomicAsync } from "./atomic-write.js";
import { writeVersionedStoreSync } from "./storage-kit.js";

describe("durable atomic writes", () => {
  let dir: string;
  beforeEach(() => {
    dir = makeTempDirSync("mokun-atomic-durable-");
    synced.fds = [];
    synced.failNext = false;
  });
  afterEach(() => vi.restoreAllMocks());

  it("flushes the temp file and then the directory before the write counts as done", () => {
    writeFileAtomic(path.join(dir, "a.json"), "{}");
    expect(synced.fds).toHaveLength(2);
  });

  it("flushes nothing for a caller whose file is rebuilt on a miss", () => {
    writeFileAtomic(path.join(dir, "cache.json"), "{}", { durable: false });
    expect(synced.fds).toHaveLength(0);
  });

  it("keeps the old file and leaves no temp file when the flush hits a full disk", () => {
    const file = path.join(dir, "a.json");
    writeFileSync(file, "old");
    synced.failNext = true;
    expect(() => writeFileAtomic(file, "new")).toThrow(/no space left/);
    expect(readFileSync(file, "utf8")).toBe("old");
    expect(readdirSync(dir)).toEqual(["a.json"]);
  });

  it("syncs the async temp file unless the write is not durable", async () => {
    const probe = await fsp.open(path.join(dir, "probe"), "w");
    const proto = Object.getPrototypeOf(probe) as { sync: () => Promise<void> };
    await probe.close();
    const sync = vi.spyOn(proto, "sync");
    await writeFileAtomicAsync(path.join(dir, "b.json"), "{}");
    const durableCalls = sync.mock.calls.length;
    await writeFileAtomicAsync(path.join(dir, "c.json"), "{}", { durable: false });
    expect(durableCalls).toBeGreaterThanOrEqual(2);
    expect(sync.mock.calls.length).toBe(durableCalls);
  });

  it("makes the versioned store write durable too", () => {
    writeVersionedStoreSync(path.join(dir, "s.json"), 1, { a: 1 });
    expect(synced.fds).toHaveLength(2);
    expect(readFileSync(path.join(dir, "s.json"), "utf8")).toContain('"schemaVersion": 1');
  });
});
