import { describe, expect, it } from "vitest";
import { persistTerminalOpen, readPersistedTerminalOpen } from "./terminal-drawer-store.js";
import type { StorageLike } from "./storage.js";

function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key)
  };
}

describe("terminal drawer persistence", () => {
  it("restores the drawer's last visibility and defaults to hidden", () => {
    const storage = memoryStorage();
    expect(readPersistedTerminalOpen(storage)).toBe(false);
    persistTerminalOpen(true, storage);
    expect(readPersistedTerminalOpen(storage)).toBe(true);
    persistTerminalOpen(false, storage);
    expect(readPersistedTerminalOpen(storage)).toBe(false);
    storage.setItem("mokun.bottomTerminalVisible", '"yes"');
    expect(readPersistedTerminalOpen(storage)).toBe(false);
  });
});
