import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";

import { workspaceChangeFeed } from "@mokun/runtime";

import {
  ensureCodegraphReady,
  spawnCodegraph,
  startCodegraphAutoSync
} from "./codegraph-manager.js";
import { withCodegraphWriteLock } from "./codegraph-write-lock.js";

const spawned = vi.hoisted(() => ({
  calls: [] as string[][],
  /** Children that never exit on their own. */
  hang: false,
  killed: [] as string[]
}));

vi.mock("./codegraph-launch.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./codegraph-launch.js")>()),
  resolveCodegraphLauncher: () => ({ command: "codegraph", prefixArgs: [] })
}));

vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  spawn: (_bin: string, args: string[]) => {
    spawned.calls.push(args);
    const child = Object.assign(new EventEmitter(), {
      kill: (signal: string) => {
        spawned.killed.push(signal);
        return true;
      }
    });
    if (!spawned.hang) setImmediate(() => child.emit("close"));
    return child;
  }
}));

let workspace: string;
let lockPath: string;

beforeEach(async () => {
  spawned.hang = false;
  spawned.killed.length = 0;
  workspace = await makeTempDir("mokun-codegraph-lock-");
  lockPath = path.join(workspace, ".codegraph", "sync.lock");
});

afterEach(() => {
  // The lock must never outlive its holder; a leak here would poison the next test.
  expect(existsSync(lockPath)).toBe(false);
});

const DEAD_PID = 2_147_483_600;

function writeForeignLock(pid: number, at = Date.now()): void {
  mkdirSync(path.dirname(lockPath), { recursive: true });
  writeFileSync(lockPath, JSON.stringify({ pid, at }));
}

describe("withCodegraphWriteLock", () => {
  it("creates the .codegraph dir and removes the lock after fn resolves", async () => {
    const result = await withCodegraphWriteLock(workspace, async () => "done");
    expect(result).toBe("done");
    expect(existsSync(path.dirname(lockPath))).toBe(true);
  });

  it("serializes two writers on the same workspace", async () => {
    const order: string[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const first = withCodegraphWriteLock(workspace, async () => {
      order.push("first-start");
      await firstGate;
      order.push("first-end");
    });
    // Wait until the first writer holds the lock.
    await new Promise((resolve) => setTimeout(resolve, 50));

    const second = withCodegraphWriteLock(workspace, async () => {
      order.push("second");
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(order).toEqual(["first-start"]);

    releaseFirst();
    await Promise.all([first, second]);
    expect(order).toEqual(["first-start", "first-end", "second"]);
  });

  it("breaks a lock whose holder is dead", async () => {
    writeForeignLock(DEAD_PID);
    await expect(withCodegraphWriteLock(workspace, async () => true)).resolves.toBe(true);
  });

  it("breaks a lock older than the staleness window", async () => {
    // Our own pid is alive, so only the age can make this lock breakable.
    writeForeignLock(process.pid, Date.now() - 11 * 60_000);
    await expect(withCodegraphWriteLock(workspace, async () => true)).resolves.toBe(true);
  });

  it("proceeds unlocked after the wait budget instead of blocking forever", async () => {
    writeForeignLock(process.pid);

    const started = Date.now();
    const ran = await withCodegraphWriteLock(workspace, async () => true, {
      waitBudgetMs: 400
    });
    expect(ran).toBe(true);
    expect(Date.now() - started).toBeGreaterThanOrEqual(350);
    // The foreign lock is not ours to remove.
    expect(existsSync(lockPath)).toBe(true);
    unlinkSync(lockPath);
  });

  it("keeps a foreign lock when fn throws and the lock was never acquired", async () => {
    const foreign = { pid: process.pid, at: Date.now() };
    writeForeignLock(foreign.pid, foreign.at);

    await expect(
      withCodegraphWriteLock(
        workspace,
        async () => {
          throw new Error("boom");
        },
        { waitBudgetMs: 100 }
      )
    ).rejects.toThrow("boom");

    expect(JSON.parse(readFileSync(lockPath, "utf8"))).toEqual(foreign);
    unlinkSync(lockPath);
  });

  it("propagates fn errors and still releases an acquired lock", async () => {
    await expect(
      withCodegraphWriteLock(workspace, async () => {
        throw new Error("sync failed");
      })
    ).rejects.toThrow("sync failed");
  });
});

describe("withCodegraphWriteLock under contention", () => {
  it("lets exactly one of two waiters break the same stale lock", async () => {
    writeForeignLock(DEAD_PID);
    let active = 0;
    let overlap = 0;
    const run = () =>
      withCodegraphWriteLock(workspace, async () => {
        active += 1;
        overlap = Math.max(overlap, active);
        await new Promise((resolve) => setTimeout(resolve, 60));
        active -= 1;
      });

    await Promise.all([run(), run(), run()]);

    expect(overlap).toBe(1);
  });

  it("refreshes the holder's timestamp while fn runs", async () => {
    let first = 0;
    let later = 0;
    await withCodegraphWriteLock(
      workspace,
      async () => {
        first = JSON.parse(readFileSync(lockPath, "utf8")).at;
        await new Promise((resolve) => setTimeout(resolve, 120));
        later = JSON.parse(readFileSync(lockPath, "utf8")).at;
      },
      { heartbeatMs: 20 }
    );
    expect(later).toBeGreaterThan(first);
  });

  it("does not delete the lock of a successor that broke it", async () => {
    const successor = { pid: process.pid, at: Date.now(), token: "successor" };
    await withCodegraphWriteLock(workspace, async () => {
      writeFileSync(lockPath, JSON.stringify(successor));
    });
    expect(JSON.parse(readFileSync(lockPath, "utf8"))).toEqual(successor);
    unlinkSync(lockPath);
  });
});

describe("lock release and heartbeat respect the break file", () => {
  it("waits out a concurrent breaker before releasing its own lock", async () => {
    const breakPath = `${lockPath}.break`;
    await withCodegraphWriteLock(workspace, async () => {
      writeFileSync(breakPath, "");
      setTimeout(() => unlinkSync(breakPath), 100);
    });
    expect(existsSync(breakPath)).toBe(false);
  });

  it("skips a heartbeat while a breaker holds the break file", async () => {
    let first = 0;
    let later = 0;
    await withCodegraphWriteLock(
      workspace,
      async () => {
        first = JSON.parse(readFileSync(lockPath, "utf8")).at;
        writeFileSync(`${lockPath}.break`, "");
        await new Promise((resolve) => setTimeout(resolve, 120));
        later = JSON.parse(readFileSync(lockPath, "utf8")).at;
        unlinkSync(`${lockPath}.break`);
      },
      { heartbeatMs: 20 }
    );
    expect(later).toBe(first);
  });
});

describe("spawnCodegraph", () => {
  beforeEach(() => {
    spawned.calls.length = 0;
  });

  it("kills a child that outlives its limit and lets the lock go", async () => {
    spawned.hang = true;
    const started = Date.now();
    await withCodegraphWriteLock(workspace, () => spawnCodegraph(["sync", workspace], 80));
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(spawned.killed).toEqual(["SIGKILL"]);
    // The next writer gets in at once.
    await expect(withCodegraphWriteLock(workspace, async () => true)).resolves.toBe(true);
  });

  it("leaves a child that exits in time alone", async () => {
    await spawnCodegraph(["sync", workspace], 80);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(spawned.killed).toEqual([]);
  });
});

describe("ensureCodegraphReady", () => {
  beforeEach(() => {
    spawned.calls.length = 0;
  });

  it("initializes and indexes a project without a DB behind one lock", async () => {
    await ensureCodegraphReady(workspace);
    expect(spawned.calls.map((args) => args[0])).toEqual(["init", "index"]);
  });

  it("skips the build when another runtime finished it while we waited", async () => {
    writeForeignLock(process.pid);
    const ready = ensureCodegraphReady(workspace);
    await new Promise((resolve) => setTimeout(resolve, 300));
    writeFileSync(path.join(workspace, ".codegraph", "codegraph.db"), "");
    unlinkSync(lockPath);

    await ready;

    expect(spawned.calls).toEqual([]);
  });
});

describe("startCodegraphAutoSync", () => {
  const SETTLE_MS = 150;
  const DEBOUNCE_MS = 5000;
  let stop: (() => void) | null = null;

  beforeEach(() => {
    spawned.calls.length = 0;
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"]
    });
  });

  afterEach(async () => {
    stop?.();
    stop = null;
    vi.useRealTimers();
    // Let a sync that already started finish and release its lock.
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
  });

  function indexWorkspace(): void {
    mkdirSync(path.join(workspace, ".codegraph"), { recursive: true });
    writeFileSync(path.join(workspace, ".codegraph", "codegraph.db"), "");
  }

  /** Report `paths` through the feed and run past its settle and the sync debounce. */
  async function changeAndWait(paths: string[]): Promise<void> {
    workspaceChangeFeed(workspace).notifyChanged(paths);
    await vi.advanceTimersByTimeAsync(SETTLE_MS + DEBOUNCE_MS);
  }

  it("syncs once after the debounce when a settled batch holds a source file", async () => {
    indexWorkspace();
    stop = startCodegraphAutoSync(workspace);

    workspaceChangeFeed(workspace).notifyChanged(["src/a.ts"]);
    await vi.advanceTimersByTimeAsync(SETTLE_MS + DEBOUNCE_MS - 1);
    expect(spawned.calls).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);
    expect(spawned.calls).toEqual([["sync", workspace, "-q"]]);
  });

  it("coalesces batches inside the debounce window into one sync", async () => {
    indexWorkspace();
    stop = startCodegraphAutoSync(workspace);

    workspaceChangeFeed(workspace).notifyChanged(["src/a.ts"]);
    await vi.advanceTimersByTimeAsync(3000);
    await changeAndWait(["src/b.py"]);

    expect(spawned.calls).toEqual([["sync", workspace, "-q"]]);
  });

  it("ignores batches without a source file", async () => {
    indexWorkspace();
    stop = startCodegraphAutoSync(workspace);

    await changeAndWait(["README.md", "assets/logo.png", ".codegraph/graph.ts"]);

    expect(spawned.calls).toEqual([]);
  });

  it("syncs on an overflowed batch, whose dropped paths may hold source", async () => {
    indexWorkspace();
    stop = startCodegraphAutoSync(workspace);

    const many = Array.from({ length: 250 }, (_, index) => `data/${index}.json`);
    await changeAndWait(many);

    expect(spawned.calls).toEqual([["sync", workspace, "-q"]]);
  });

  it("does not sync before the index exists", async () => {
    stop = startCodegraphAutoSync(workspace);

    await changeAndWait(["src/a.ts"]);

    expect(spawned.calls).toEqual([]);
  });

  it("stops reacting once cleaned up", async () => {
    indexWorkspace();
    const cleanup = startCodegraphAutoSync(workspace);

    workspaceChangeFeed(workspace).notifyChanged(["src/a.ts"]);
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    cleanup();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(spawned.calls).toEqual([]);

    await changeAndWait(["src/b.ts"]);
    expect(spawned.calls).toEqual([]);
    expect(workspaceChangeFeed(workspace).subscriberCount).toBe(0);
  });
});
