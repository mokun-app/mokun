import { describe, expect, it } from "vitest";

import { LruMap } from "./lru-map.js";

describe("LruMap", () => {
  it("drops the oldest key past its capacity and reports it", () => {
    const evicted: string[] = [];
    const map = new LruMap<string, number>(2, (key) => evicted.push(key));
    map.set("alpha", 1).set("beta", 2).set("gamma", 3);
    expect([...map.keys()]).toEqual(["beta", "gamma"]);
    expect(evicted).toEqual(["alpha"]);
  });

  it("counts a read as use, a peek not", () => {
    const map = new LruMap<string, number>(2);
    map.set("alpha", 1).set("beta", 2);
    map.get("alpha");
    map.set("gamma", 3);
    expect(map.has("alpha")).toBe(true);
    expect(map.has("beta")).toBe(false);

    map.peek("alpha");
    map.set("delta", 4);
    expect(map.has("alpha")).toBe(false);
  });

  it("does not report an overwrite, a delete or a clear as eviction", () => {
    const evicted: string[] = [];
    const map = new LruMap<string, number>(2, (key) => evicted.push(key));
    map.set("alpha", 1).set("alpha", 2).set("beta", 3);
    map.delete("beta");
    map.clear();
    expect(evicted).toEqual([]);
    expect(map.size).toBe(0);
  });
});
