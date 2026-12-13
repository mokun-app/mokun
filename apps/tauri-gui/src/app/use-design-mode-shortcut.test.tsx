// @vitest-environment jsdom
import { fireEvent, render, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { APP_SHORTCUTS, GLOBAL_HOTKEYS, matchesShortcut } from "../application/app-menu-model.js";
import { modeChord, modeForLetter, useDesignModeShortcut } from "./use-design-mode-shortcut.js";

const press = (key: string, init: KeyboardEventInit = {}, on: EventTarget = window): boolean =>
  on.dispatchEvent(
    new KeyboardEvent("keydown", { key, code: `Key${key.toUpperCase()}`, bubbles: true, ...init })
  );

describe("the design mode keys", () => {
  it("name V, C and B and nothing else", () => {
    const chord = (key: string, init: KeyboardEventInit = {}) =>
      modeChord({
        key,
        code: `Key${key.toUpperCase()}`,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false,
        ...init
      });
    expect(chord("v")).toBe("edit");
    expect(chord("c")).toBe("comment");
    expect(chord("b")).toBe("operate");
    expect(chord("x")).toBeNull();
    expect(chord("c", { metaKey: true }), "copy stays copy").toBeNull();
    expect(chord("v", { ctrlKey: true }), "paste stays paste").toBeNull();
    expect(chord("b", { shiftKey: true })).toBeNull();
  });

  it("answer a letter the page agent forwards from the focused frame with the same table", () => {
    expect(modeForLetter("v")).toBe("edit");
    expect(modeForLetter("c")).toBe("comment");
    expect(modeForLetter("b")).toBe("operate");
    for (const letter of ["x", "ß", "я", "é"]) expect(modeForLetter(letter), letter).toBeNull();
  });

  it("collide with no window hotkey and no other shortcut", () => {
    const modes = [
      APP_SHORTCUTS.designModeEdit,
      APP_SHORTCUTS.designModeComment,
      APP_SHORTCUTS.designModeOperate
    ];
    const others = Object.values(APP_SHORTCUTS).filter((spec) => !modes.includes(spec as never));
    for (const mode of modes) {
      const event = {
        key: mode.key.toLowerCase(),
        code: `Key${mode.key}`,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false
      };
      for (const spec of others) expect(matchesShortcut(event, spec)).toBe(false);
      for (const [spec] of GLOBAL_HOTKEYS) expect(matchesShortcut(event, spec)).toBe(false);
    }
  });

  it("set the mode while the design preview is shown", () => {
    const setMode = vi.fn();
    renderHook(() => useDesignModeShortcut(setMode, true));
    press("c");
    press("b");
    press("v");
    expect(setMode.mock.calls).toEqual([["comment"], ["operate"], ["edit"]]);
  });

  it("do nothing while no page is shown", () => {
    const setMode = vi.fn();
    renderHook(() => useDesignModeShortcut(setMode, false));
    press("c");
    expect(setMode).not.toHaveBeenCalled();
  });

  it("leave a key to a field, an editable element and a held key", () => {
    const setMode = vi.fn();
    renderHook(() => useDesignModeShortcut(setMode, true));
    const { container } = render(
      <div>
        <input aria-label="note" />
        <textarea aria-label="body" />
        <div contentEditable suppressContentEditableWarning aria-label="rich" />
      </div>
    );
    for (const field of container.querySelectorAll("input, textarea, [contenteditable]")) {
      fireEvent.keyDown(field, { key: "c", code: "KeyC" });
    }
    press("c", { repeat: true });
    press("c", { altKey: true });
    expect(setMode).not.toHaveBeenCalled();
  });
});
