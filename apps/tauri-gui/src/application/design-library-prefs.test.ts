import { describe, expect, it } from "vitest";
import {
  persistDesignProjectLayout,
  persistDesignProjectSort,
  readDesignProjectLayout,
  readDesignProjectSort
} from "./design-library-prefs.js";
import type { StorageLike } from "./storage.js";

function memory(initial: Record<string, string> = {}): StorageLike {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key)
  };
}

describe("design library preferences", () => {
  it("starts on last viewed in a grid", () => {
    const storage = memory();
    expect(readDesignProjectSort(storage)).toBe("viewed");
    expect(readDesignProjectLayout(storage)).toBe("grid");
  });

  it("remembers the order and the layout", () => {
    const storage = memory();
    persistDesignProjectSort("name", storage);
    persistDesignProjectLayout("list", storage);
    expect(readDesignProjectSort(storage)).toBe("name");
    expect(readDesignProjectLayout(storage)).toBe("list");
  });

  it("falls back on an unknown or malformed value and survives missing storage", () => {
    const storage = memory({
      "mokun.designProjectSort": JSON.stringify("oldest"),
      "mokun.designProjectLayout": "{not json"
    });
    expect(readDesignProjectSort(storage)).toBe("viewed");
    expect(readDesignProjectLayout(storage)).toBe("grid");
    expect(readDesignProjectSort(null)).toBe("viewed");
    expect(() => persistDesignProjectSort("edited", null)).not.toThrow();
  });
});
