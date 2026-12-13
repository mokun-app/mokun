import { describe, expect, it } from "vitest";
import { persistDesignFormatExpanded, readDesignFormatExpanded } from "./design-format-prefs.js";

function memory(): {
  getItem: (k: string) => string | null;
  setItem: (k: string, v: string) => void;
  removeItem: (k: string) => void;
} {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key)
  };
}

describe("design format prefs", () => {
  it("is open until the viewer folds it, then stays folded", () => {
    const storage = memory();
    expect(readDesignFormatExpanded(storage)).toBe(true);
    persistDesignFormatExpanded(false, storage);
    expect(readDesignFormatExpanded(storage)).toBe(false);
    persistDesignFormatExpanded(true, storage);
    expect(readDesignFormatExpanded(storage)).toBe(true);
  });
});
