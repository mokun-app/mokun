import { describe, expect, it } from "vitest";
import {
  terminalClipboardKey,
  terminalRightClick,
  terminalSkipsShell,
  type TerminalKey
} from "./terminal-keys.js";

const press = (key: string, mods: Partial<TerminalKey> = {}): TerminalKey => ({
  key,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  metaKey: false,
  ...mods
});

describe("terminalClipboardKey on Windows", () => {
  it("copies with Ctrl+C only while something is selected, else the shell gets ^C", () => {
    expect(terminalClipboardKey(press("c", { ctrlKey: true }), "windows", true)).toBe("copy");
    expect(terminalClipboardKey(press("c", { ctrlKey: true }), "windows", false)).toBeNull();
  });

  it("copies with Ctrl+Shift+C and Ctrl+Insert", () => {
    const shifted = press("C", { ctrlKey: true, shiftKey: true });
    expect(terminalClipboardKey(shifted, "windows", true)).toBe("copy");
    expect(terminalClipboardKey(press("Insert", { ctrlKey: true }), "windows", true)).toBe("copy");
  });

  it("pastes with Ctrl+V, Ctrl+Shift+V and Shift+Insert", () => {
    expect(terminalClipboardKey(press("v", { ctrlKey: true }), "windows", false)).toBe("paste");
    expect(
      terminalClipboardKey(press("V", { ctrlKey: true, shiftKey: true }), "windows", false)
    ).toBe("paste");
    expect(terminalClipboardKey(press("Insert", { shiftKey: true }), "windows", false)).toBe(
      "paste"
    );
  });

  it("leaves Alt chords and plain letters to the shell", () => {
    expect(
      terminalClipboardKey(press("v", { ctrlKey: true, altKey: true }), "windows", false)
    ).toBe(null);
    expect(terminalClipboardKey(press("c"), "windows", true)).toBeNull();
  });
});

describe("terminalClipboardKey elsewhere", () => {
  it("keeps Ctrl+C as ^C on Linux and copies with Ctrl+Shift+C", () => {
    expect(terminalClipboardKey(press("c", { ctrlKey: true }), "linux", true)).toBeNull();
    expect(terminalClipboardKey(press("C", { ctrlKey: true, shiftKey: true }), "linux", true)).toBe(
      "copy"
    );
    expect(terminalClipboardKey(press("v", { ctrlKey: true }), "linux", false)).toBeNull();
    expect(
      terminalClipboardKey(press("V", { ctrlKey: true, shiftKey: true }), "linux", false)
    ).toBe("paste");
  });

  it("uses Cmd+C and Cmd+V on macOS", () => {
    expect(terminalClipboardKey(press("c", { metaKey: true }), "macos", true)).toBe("copy");
    expect(terminalClipboardKey(press("c", { metaKey: true }), "macos", false)).toBeNull();
    expect(terminalClipboardKey(press("v", { metaKey: true }), "macos", false)).toBe("paste");
    expect(terminalClipboardKey(press("c", { ctrlKey: true }), "macos", true)).toBeNull();
  });
});

describe("right click", () => {
  it("copies a selection and pastes otherwise", () => {
    expect(terminalRightClick(true)).toBe("copy");
    expect(terminalRightClick(false)).toBe("paste");
  });
});

describe("chords that skip the shell", () => {
  it("lets the terminal toggles through and keeps the shell's control keys", () => {
    expect(terminalSkipsShell({ ...press("j", { ctrlKey: true }), code: "KeyJ" }, "windows")).toBe(
      true
    );
    expect(
      terminalSkipsShell({ ...press("`", { ctrlKey: true }), code: "Backquote" }, "windows")
    ).toBe(true);
    expect(terminalSkipsShell({ ...press("k", { ctrlKey: true }), code: "KeyK" }, "windows")).toBe(
      false
    );
    expect(terminalSkipsShell({ ...press("j", { ctrlKey: true }), code: "KeyJ" }, "macos")).toBe(
      false
    );
  });
});
