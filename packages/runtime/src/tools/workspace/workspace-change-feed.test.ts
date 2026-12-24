import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FsChangeEvent } from "../fs-watcher.js";
import {
  MAX_SETTLED_PATHS,
  WorkspaceChangeFeed,
  type WorkspaceWatchSeam
} from "./workspace-change-feed.js";

function fakeWatch() {
  const state = {
    starts: 0,
    stops: 0,
    emit: (_event: FsChangeEvent) => {},
    degrade: (_error: unknown) => {}
  };
  const watch: WorkspaceWatchSeam = (_root, onEvent, onDegraded) => {
    state.starts += 1;
    state.emit = onEvent;
    state.degrade = onDegraded;
    return {
      stop: () => {
        state.stops += 1;
      }
    };
  };
  return { state, watch };
}

describe("WorkspaceChangeFeed", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shares one watcher across subscribers and stops it with the last one", () => {
    const { state, watch } = fakeWatch();
    const feed = new WorkspaceChangeFeed("/ws", { watch });
    const offA = feed.onEvent(() => {});
    const offB = feed.onSettled(() => {});
    expect(state.starts).toBe(1);
    offA();
    expect(state.stops).toBe(0);
    offB();
    expect(state.stops).toBe(1);
  });

  it("forwards raw events and settles a burst into one revision", () => {
    const { state, watch } = fakeWatch();
    const feed = new WorkspaceChangeFeed("/ws", { watch, settleMs: 100, maxSettleWaitMs: 1000 });
    const raw: string[] = [];
    const batches: Array<{ revision: number; paths: string[] }> = [];
    feed.onEvent((event) => raw.push(event.path));
    feed.onSettled((batch) => batches.push(batch));

    state.emit({ event: "add", path: "src/a.ts" });
    vi.advanceTimersByTime(50);
    state.emit({ event: "change", path: "src/b.ts" });
    state.emit({ event: "change", path: "src/a.ts" });
    expect(batches).toHaveLength(0);
    vi.advanceTimersByTime(100);

    expect(raw).toEqual(["src/a.ts", "src/b.ts", "src/a.ts"]);
    expect(batches).toEqual([{ revision: 1, paths: ["src/a.ts", "src/b.ts"], overflow: false }]);
    expect(feed.revision).toBe(1);
  });

  it("settles a continuous burst at the max wait", () => {
    const { state, watch } = fakeWatch();
    const feed = new WorkspaceChangeFeed("/ws", { watch, settleMs: 100, maxSettleWaitMs: 300 });
    const revisions: number[] = [];
    feed.onSettled((batch) => revisions.push(batch.revision));
    for (let i = 0; i < 10; i += 1) {
      state.emit({ event: "change", path: `f${i}` });
      vi.advanceTimersByTime(60);
    }
    expect(revisions.length).toBeGreaterThanOrEqual(1);
  });

  it("flags overflow instead of carrying unbounded paths", () => {
    const { state, watch } = fakeWatch();
    const feed = new WorkspaceChangeFeed("/ws", { watch, settleMs: 10 });
    let last: { paths: string[]; overflow: boolean } | null = null;
    feed.onSettled((batch) => {
      last = batch;
    });
    for (let i = 0; i < MAX_SETTLED_PATHS + 5; i += 1) {
      state.emit({ event: "add", path: `node_modules_like/${i}` });
    }
    vi.advanceTimersByTime(20);
    expect(last!.paths).toHaveLength(MAX_SETTLED_PATHS);
    expect(last!.overflow).toBe(true);
  });

  it("settles paths reported by in-process writers and normalizes absolute ones", () => {
    const { watch } = fakeWatch();
    const feed = new WorkspaceChangeFeed("/ws", { watch, settleMs: 10 });
    const batches: Array<{ paths: string[] }> = [];
    feed.onSettled((batch) => batches.push(batch));
    feed.notifyChanged(["/ws/src/x.ts", "docs/y.md", "/elsewhere/z.ts"]);
    vi.advanceTimersByTime(20);
    expect(batches[0]!.paths).toEqual(["docs/y.md", "src/x.ts"]);
  });

  it("settles one overflow batch when the watcher gives up and does not restart it", () => {
    const { state, watch } = fakeWatch();
    const feed = new WorkspaceChangeFeed("/ws", { watch, settleMs: 10 });
    const batches: Array<{ revision: number; paths: string[]; overflow: boolean }> = [];
    feed.onSettled((batch) => batches.push(batch));
    expect(feed.watching).toBe(true);

    state.degrade(new Error("EMFILE"));
    vi.advanceTimersByTime(20);
    feed.onEvent(() => {});

    expect(feed.watching).toBe(false);
    expect(batches).toEqual([{ revision: 1, paths: [], overflow: true }]);
    expect(state.starts).toBe(1);
  });

  it("reports watching only while a watcher runs", () => {
    const { watch } = fakeWatch();
    const feed = new WorkspaceChangeFeed("/ws", { watch });
    expect(feed.watching).toBe(false);
    const off = feed.onEvent(() => {});
    expect(feed.watching).toBe(true);
    off();
    expect(feed.watching).toBe(false);
  });
});
