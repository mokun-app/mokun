import { describe, expect, it } from "vitest";
import { readJson, removeKey, writeJson } from "./storage.js";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string): string | null => map.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      map.set(key, value);
    },
    removeItem: (key: string): void => {
      map.delete(key);
    },
    raw: map
  };
}

describe("storage", () => {
  it("round-trips JSON and tolerates malformed values", () => {
    const storage = memoryStorage();
    expect(readJson(storage, "k")).toBeNull();
    writeJson(storage, "k", { a: 1 });
    expect(readJson(storage, "k")).toEqual({ a: 1 });
    storage.setItem("k", "{bad");
    expect(readJson(storage, "k")).toBeNull();
    removeKey(storage, "k");
    expect(storage.getItem("k")).toBeNull();
  });

  it("no-ops without a store (server/SSR)", () => {
    expect(readJson(null, "k")).toBeNull();
    expect(() => writeJson(null, "k", 1)).not.toThrow();
    expect(() => removeKey(null, "k")).not.toThrow();
  });
});
