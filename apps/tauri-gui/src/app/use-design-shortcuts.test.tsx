// @vitest-environment jsdom
import { fireEvent } from "@testing-library/react";
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { isBackChord, useDesignBackShortcut } from "./use-design-shortcuts.js";

const chord = { key: "[", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false };

describe("design shortcuts", () => {
  it("reads Cmd/Ctrl+[ and nothing that types a bracket", () => {
    expect(isBackChord(chord)).toBe(true);
    expect(isBackChord({ ...chord, metaKey: false, ctrlKey: true })).toBe(true);
    expect(isBackChord({ ...chord, metaKey: false })).toBe(false);
    expect(isBackChord({ ...chord, altKey: true, ctrlKey: true })).toBe(false);
    expect(isBackChord({ ...chord, key: "]" })).toBe(false);
  });

  it("leaves the open design only while one is open", () => {
    const onBack = vi.fn();
    const { rerender } = renderHook(({ on }) => useDesignBackShortcut(on, onBack), {
      initialProps: { on: false }
    });
    fireEvent.keyDown(window, { key: "[", metaKey: true });
    expect(onBack).not.toHaveBeenCalled();
    rerender({ on: true });
    fireEvent.keyDown(window, { key: "[", metaKey: true });
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
