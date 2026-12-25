import { mkdirSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { statSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import { FileLock, ReadStateTracker, validateSandbox, validateWriteTarget } from "./guards.js";
import { makeTempDirSync } from "@mokun/core/test-support";

let dir: string;
let file: string;

beforeEach(() => {
  dir = makeTempDirSync("mokun-tracker-");
  file = path.join(dir, "WorldGenerator.js");
  writeFileSync(file, "export const rooms = 1;\n", "utf8");
});

describe("ReadStateTracker — content-hash detection", () => {
  it("does not treat a bare touch (mtime bump, same bytes) as stale", async () => {
    const tracker = new ReadStateTracker();
    tracker.record(file, statSync(file).mtimeMs);

    // Advance mtime a full second into the future without changing content.
    const future = new Date(Date.now() + 1000);
    utimesSync(file, future, future);

    expect(await tracker.isStale(file)).toBe(false);
  });

  it("clears a watcher false-alarm when the bytes are unchanged", () => {
    const tracker = new ReadStateTracker();
    tracker.record(file, statSync(file).mtimeMs);

    // Simulate the fs watcher flagging the agent's own write / a touch.
    tracker.markExternalModification(file);
    expect(tracker.isExternallyModified(file)).toBe(false);
  });

  it("still catches a real external content change", async () => {
    const tracker = new ReadStateTracker();
    tracker.record(file, statSync(file).mtimeMs);

    writeFileSync(file, "export const rooms = 999; // edited elsewhere\n", "utf8");
    tracker.markExternalModification(file);

    expect(await tracker.isStale(file)).toBe(true);
    expect(tracker.isExternallyModified(file)).toBe(true);
  });

  it("records the exact written content when provided (no re-read needed)", async () => {
    const tracker = new ReadStateTracker();
    const written = "export const rooms = 42;\n";
    writeFileSync(file, written, "utf8");
    tracker.record(file, statSync(file).mtimeMs, written);
    expect(await tracker.isStale(file)).toBe(false);
  });
});

describe("FileLock.withLocks", () => {
  it("takes one lock for spellings of a file and frees it when the body throws", async () => {
    const spellings = [
      file,
      path.join(dir, ".", "WorldGenerator.js"),
      path.join(dir, "x", "..", "WorldGenerator.js")
    ];
    await expect(
      FileLock.withLocks(spellings, async () => {
        throw new Error("boom");
      })
    ).rejects.toThrow("boom");
    await expect(
      Promise.race([
        FileLock.withLocks(spellings, async () => "ok"),
        new Promise((_, reject) => setTimeout(() => reject(new Error("lock leaked")), 1000))
      ])
    ).resolves.toBe("ok");
  });
});

describe("FileLock.acquire", () => {
  it("hands the lock to waiters in arrival order", async () => {
    const lock = path.join(dir, "fifo.txt");
    const order: number[] = [];
    await FileLock.acquire(lock);
    const waiters = [1, 2, 3].map((n) =>
      FileLock.acquire(lock).then(() => {
        order.push(n);
        FileLock.release(lock);
      })
    );
    FileLock.release(lock);
    await Promise.all(waiters);
    expect(order).toEqual([1, 2, 3]);
  });

  it("fails with a file-busy error when the holder never releases", async () => {
    const lock = path.join(dir, "stuck.txt");
    await FileLock.acquire(lock);
    await expect(FileLock.acquire(lock, { waitMs: 20 })).rejects.toThrow(/File busy/);
    FileLock.release(lock);
    await FileLock.acquire(lock, { waitMs: 20 });
    FileLock.release(lock);
  });

  it("stops waiting when the caller's signal aborts, without losing the next waiter", async () => {
    const lock = path.join(dir, "abort.txt");
    const controller = new AbortController();
    await FileLock.acquire(lock);
    const cancelled = FileLock.acquire(lock, { signal: controller.signal });
    const next = FileLock.acquire(lock);
    controller.abort();
    await expect(cancelled).rejects.toThrow(/Cancelled/);
    FileLock.release(lock);
    await next;
    FileLock.release(lock);
  });
});

describe("validateSandbox with a dangling symlink ancestor", () => {
  it("refuses a path under a dangling link that points outside the workspace", () => {
    const base = makeTempDirSync("mokun-dangling-");
    const root = path.join(base, "ws");
    mkdirSync(root);
    symlinkSync(path.join(base, "outside", "missing"), path.join(root, "link"));
    expect(() => validateWriteTarget(root, "link/x.txt")).toThrow(/escapes workspace sandbox/);
    expect(() => validateWriteTarget(root, "link/deep/er/x.txt")).toThrow(
      /escapes workspace sandbox/
    );
  });

  it("still allows a missing tail under an existing directory", () => {
    const root = makeTempDirSync("mokun-dangling-ok-");
    expect(validateWriteTarget(root, "new/dir/x.txt")).toBe(path.join(root, "new", "dir", "x.txt"));
  });
});

describe("validateSandbox home spelling", () => {
  it("reads a bare ~ as the home folder, like ~/…", () => {
    const root = makeTempDirSync("mokun-home-spelling-");
    expect(() => validateSandbox(root, "~")).toThrow(/escapes workspace sandbox/);
    expect(validateSandbox(root, "~", [os.homedir()])).toBe(os.homedir());
    expect(validateSandbox(root, "~/notes.txt", [os.homedir()])).toBe(
      path.join(os.homedir(), "notes.txt")
    );
  });
});

describe("sandbox escape message", () => {
  it("names the cause, the resolved path and the open folders for an outside path", () => {
    const root = makeTempDirSync("mokun-escape-out-");
    const outside = path.join(path.dirname(root), "elsewhere", "notes.txt");
    let message = "";
    try {
      validateSandbox(root, outside);
    } catch (error) {
      message = error instanceof Error ? error.message : "";
    }
    expect(message).toContain("outside the workspace");
    expect(message).toContain(`Open folders: ${root}`);
    expect(message).toContain("relative to the workspace root");
  });

  it("says a link points outside when the target exists", () => {
    const base = makeTempDirSync("mokun-escape-link-");
    const root = path.join(base, "ws");
    mkdirSync(root);
    mkdirSync(path.join(base, "outside"));
    writeFileSync(path.join(base, "outside", "a.txt"), "x", "utf8");
    symlinkSync(path.join(base, "outside"), path.join(root, "link"));
    expect(() => validateSandbox(root, "link/a.txt")).toThrow(/goes through a link/);
  });

  it("says a broken link cannot be checked", () => {
    const base = makeTempDirSync("mokun-escape-dangling-");
    const root = path.join(base, "ws");
    mkdirSync(root);
    symlinkSync(path.join(base, "gone", "x"), path.join(root, "link"));
    expect(() => validateSandbox(root, "link")).toThrow(/link on the path is broken/);
  });
});
