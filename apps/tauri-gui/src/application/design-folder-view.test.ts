import { describe, expect, it } from "vitest";
import {
  persistExpandedDesignFolders,
  readExpandedDesignFolders,
  withFolderExpanded
} from "./design-folder-view.js";
import type { StorageLike } from "./storage.js";

function memory(initial: Record<string, string> = {}): StorageLike {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key)
  };
}

describe("design folder view state", () => {
  it("persists the open folders and reads them back", () => {
    const storage = memory();
    persistExpandedDesignFolders(new Set(["b", "a"]), storage);
    expect([...readExpandedDesignFolders(storage)]).toEqual(["a", "b"]);
  });

  it("reads an unreadable or foreign value as all closed", () => {
    expect(readExpandedDesignFolders(memory({ "mokun.designFolderExpanded": "{oops" })).size).toBe(
      0
    );
    expect([
      ...readExpandedDesignFolders(memory({ "mokun.designFolderExpanded": '["a",3,""]' }))
    ]).toEqual(["a"]);
    expect(readExpandedDesignFolders(null).size).toBe(0);
  });

  it("toggles, forces and keeps the same set when nothing changes", () => {
    const empty: ReadonlySet<string> = new Set();
    const opened = withFolderExpanded(empty, "f1");
    expect(opened.has("f1")).toBe(true);
    expect(withFolderExpanded(opened, "f1").has("f1")).toBe(false);
    expect(withFolderExpanded(opened, "f1", true)).toBe(opened);
    expect(withFolderExpanded(empty, "f1", false)).toBe(empty);
  });
});
