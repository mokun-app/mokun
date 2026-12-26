// The read-only roots of the served projects share one change feed per root with the knowledge freshness watcher.
import path from "node:path";
import type { WorkspaceChangeBatch } from "@mokun/runtime";
import { describe, expect, it } from "vitest";

import { followKnownReadOnlyRoots } from "./project-feed.js";

/** A feed whose settled batches the test delivers itself: no watcher, no timers. */
function fakeFeeds() {
  const listeners = new Map<string, Set<(batch: WorkspaceChangeBatch) => void>>();
  const feedFor = (root: string) => ({
    onSettled(listener: (batch: WorkspaceChangeBatch) => void) {
      const set = listeners.get(root) ?? new Set();
      listeners.set(root, set);
      set.add(listener);
      return () => void set.delete(listener);
    }
  });
  const settle = (root: string, paths: string[]): void => {
    for (const listener of listeners.get(root) ?? [])
      listener({ revision: 1, paths, overflow: false });
  };
  const subscribers = (root: string): number => listeners.get(root)?.size ?? 0;
  return { feedFor, settle, subscribers };
}

describe("followKnownReadOnlyRoots", () => {
  it("delivers settled batches per root, binds a root attached later and drops one removed", () => {
    const base = path.resolve("/projects");
    const orchard = path.join(base, "orchard");
    const meadow = path.join(base, "meadow");
    let roots = [orchard];
    const rebuilt = new Set<() => void>();
    const ctx = {
      isChatMode: true,
      workspaceRoot: base,
      projects: {
        known: () => [{ chat: { readOnlyRoots: roots } }],
        onRebuilt: (listener: () => void) => {
          rebuilt.add(listener);
          return () => rebuilt.delete(listener);
        }
      }
    } as never;
    const feeds = fakeFeeds();
    const seen: Array<[string, string[]]> = [];
    const stop = followKnownReadOnlyRoots(
      ctx,
      (root, batch) => seen.push([root, batch.paths]),
      feeds.feedFor
    );

    feeds.settle(orchard, ["DESIGN.md"]);
    expect(seen).toEqual([[orchard, ["DESIGN.md"]]]);

    roots = [orchard, meadow];
    for (const listener of rebuilt) listener();
    feeds.settle(meadow, ["a.css"]);
    expect(seen.at(-1)).toEqual([meadow, ["a.css"]]);

    roots = [meadow];
    for (const listener of rebuilt) listener();
    expect(feeds.subscribers(orchard)).toBe(0);
    expect(feeds.subscribers(meadow)).toBe(1);

    stop();
    expect(feeds.subscribers(meadow)).toBe(0);
    expect(rebuilt.size).toBe(0);
  });
});
