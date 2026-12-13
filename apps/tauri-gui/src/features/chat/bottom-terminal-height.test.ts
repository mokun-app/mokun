import { afterEach, describe, expect, it, vi } from "vitest";
import {
  TERMINAL_DEFAULT_HEIGHT,
  TERMINAL_HEIGHT_STORAGE_KEY,
  clampTerminalHeight,
  dragTerminalHeight,
  readStoredTerminalHeight,
  terminalMaximumHeight,
  writeStoredTerminalHeight
} from "./bottom-terminal-height.js";

describe("bottom terminal height policy (Swift BottomTerminalPanel)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("caps the drawer at 30% of the column, never above 600", () => {
    expect(terminalMaximumHeight(961)).toBeCloseTo(288.3);
    expect(terminalMaximumHeight(4000)).toBe(600);
    expect(terminalMaximumHeight(-5)).toBe(0);
  });

  it("clamps into [120, maximum] and drags upward to grow", () => {
    expect(clampTerminalHeight(40, 288)).toBe(120);
    expect(clampTerminalHeight(900, 288)).toBe(288);
    expect(dragTerminalHeight(240, -30, 288)).toBe(270);
    expect(dragTerminalHeight(240, 500, 288)).toBe(120);
    // A stored height above the current maximum drags from the maximum.
    expect(dragTerminalHeight(500, 10, 288)).toBe(278);
  });

  it("persists the height and tolerates missing or broken storage", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value)
    });
    expect(readStoredTerminalHeight()).toBe(TERMINAL_DEFAULT_HEIGHT);
    writeStoredTerminalHeight(263.6);
    expect(store.get(TERMINAL_HEIGHT_STORAGE_KEY)).toBe("264");
    expect(readStoredTerminalHeight()).toBe(264);
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      }
    });
    expect(readStoredTerminalHeight()).toBe(TERMINAL_DEFAULT_HEIGHT);
    expect(() => writeStoredTerminalHeight(200)).not.toThrow();
  });
});
