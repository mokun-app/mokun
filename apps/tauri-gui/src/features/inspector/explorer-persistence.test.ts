import { describe, expect, it } from "vitest";
import {
  expansionScope,
  loadExpandedFolders,
  saveExpandedFolders
} from "./explorer-persistence.js";
import type { StorageLike } from "../../application/storage.js";

function memoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key)
  };
}

const throwing: StorageLike = {
  getItem: () => {
    throw new Error("SecurityError");
  },
  setItem: () => {
    throw new Error("QuotaExceededError");
  },
  removeItem: () => undefined
};

describe("explorer expansion persistence", () => {
  it("round-trips per workspace root", () => {
    const storage = memoryStorage();
    saveExpandedFolders("/w", new Set(["src", "docs"]), storage);
    expect([...loadExpandedFolders("/w", storage)].sort()).toEqual(["docs", "src"]);
    expect(loadExpandedFolders("/other", storage).size).toBe(0);
  });

  it("keeps a working folder's expansion apart from a workspace at the same path", () => {
    const storage = memoryStorage();
    saveExpandedFolders(expansionScope("/w", "workspace"), new Set(["src"]), storage);
    saveExpandedFolders(expansionScope("/w", "working-folder"), new Set(["notes"]), storage);
    expect([...loadExpandedFolders(expansionScope("/w", "workspace"), storage)]).toEqual(["src"]);
    expect([...loadExpandedFolders(expansionScope("/w", "working-folder"), storage)]).toEqual([
      "notes"
    ]);
    expect(expansionScope("/w", "workspace")).toBe("/w");
  });

  it("works without storage and survives throwing / corrupt storage", () => {
    expect(loadExpandedFolders("/w", null).size).toBe(0);
    expect(() => saveExpandedFolders("/w", new Set(["a"]), null)).not.toThrow();
    expect(loadExpandedFolders("/w", throwing).size).toBe(0);
    expect(() => saveExpandedFolders("/w", new Set(["a"]), throwing)).not.toThrow();
    const storage = memoryStorage();
    storage.setItem("mokun.explorer.expanded:/w", '{"not":"an array"}');
    expect(loadExpandedFolders("/w", storage).size).toBe(0);
    storage.setItem("mokun.explorer.expanded:/w", '["ok", 3, null]');
    expect([...loadExpandedFolders("/w", storage)]).toEqual(["ok"]);
  });
});
