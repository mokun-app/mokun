import { describe, expect, it } from "vitest";
import { DetailCache } from "./chat-detail-cache.js";

describe("DetailCache", () => {
  it("keys by connection, kind, session, and id", () => {
    const cache = new DetailCache(10);
    cache.store(DetailCache.key("c1", "turn", "s1", "t1"), "body");
    expect(cache.get(DetailCache.key("c1", "turn", "s1", "t1"))).toBe("body");
    expect(cache.get(DetailCache.key("c2", "turn", "s1", "t1"))).toBeUndefined();
    expect(cache.get(DetailCache.key("c1", "message", "s1", "t1"))).toBeUndefined();
    expect(cache.size()).toBe(1);
  });

  it("evicts oldest entries past the cap", () => {
    const cache = new DetailCache(2);
    cache.store(DetailCache.key("c", "turn", "s", "1"), "one");
    cache.store(DetailCache.key("c", "turn", "s", "2"), "two");
    cache.store(DetailCache.key("c", "turn", "s", "3"), "three");
    expect(cache.get(DetailCache.key("c", "turn", "s", "1"))).toBeUndefined();
    expect(cache.size()).toBe(2);
  });

  it("invalidates one session including in-flight entries", () => {
    const cache = new DetailCache(10);
    cache.store(DetailCache.key("c", "turn", "s1", "t1"), "a");
    cache.store(DetailCache.key("c", "turn", "s2", "t1"), "b");
    cache.track(DetailCache.key("c", "turn", "s1", "t2"), Promise.resolve(null));
    cache.invalidateSession("s1");
    expect(cache.get(DetailCache.key("c", "turn", "s1", "t1"))).toBeUndefined();
    expect(cache.pendingFor(DetailCache.key("c", "turn", "s1", "t2"))).toBeUndefined();
    expect(cache.get(DetailCache.key("c", "turn", "s2", "t1"))).toBe("b");
  });

  it("clears everything on nullish session or explicit clear", () => {
    const cache = new DetailCache(10);
    cache.store(DetailCache.key("c", "turn", "s1", "t1"), "a");
    cache.invalidateSession(null);
    expect(cache.size()).toBe(0);
    cache.store(DetailCache.key("c", "turn", "s1", "t1"), "a");
    cache.clear();
    expect(cache.size()).toBe(0);
  });
});
