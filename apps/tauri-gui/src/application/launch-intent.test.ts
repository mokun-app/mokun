import { describe, expect, it } from "vitest";
import { initialAppShell } from "./app-shell-store.js";
import { clearLaunchIntent, persistLaunchIntent, readLaunchIntent } from "./launch-intent.js";
import type { StorageLike } from "./storage.js";

function memoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key)
  };
}

describe("launch intent", () => {
  it("round-trips a prompt and clears it", () => {
    const storage = memoryStorage();
    expect(readLaunchIntent(storage)).toEqual({});
    persistLaunchIntent({ composerSeed: "Explain this project" }, storage);
    expect(readLaunchIntent(storage)).toEqual({ composerSeed: "Explain this project" });
    clearLaunchIntent(storage);
    expect(readLaunchIntent(storage)).toEqual({});
  });

  it("seeds the next shell's composer and opens no window over it", () => {
    const storage = memoryStorage();
    persistLaunchIntent({ composerSeed: "Hello" }, storage);
    const shell = initialAppShell(storage);
    expect(shell.composerSeed).toEqual({ text: "Hello", nonce: 1 });
    expect(shell.modal).toBeNull();
    expect(initialAppShell(memoryStorage()).composerSeed).toBeNull();
  });
});
