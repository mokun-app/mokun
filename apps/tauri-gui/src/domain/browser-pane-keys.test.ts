import { describe, expect, it } from "vitest";
import {
  browserClipboardChord,
  browserKeyInput,
  browserShortcut,
  zoomStep
} from "./browser-pane-keys.js";

const keys = { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false };

describe("browserKeyInput", () => {
  it("sends printable keys as text and named keys by Playwright name", () => {
    expect(browserKeyInput({ ...keys, key: "a" })).toEqual({ kind: "text", text: "a" });
    expect(browserKeyInput({ ...keys, key: "A", shiftKey: true })).toEqual({
      kind: "text",
      text: "A"
    });
    expect(browserKeyInput({ ...keys, key: "Enter" })).toEqual({ kind: "key", key: "Enter" });
    expect(browserKeyInput({ ...keys, key: "ArrowLeft", shiftKey: true })).toEqual({
      kind: "key",
      key: "Shift+ArrowLeft"
    });
  });

  it("encodes Cmd/Ctrl combos and ignores bare modifiers", () => {
    expect(browserKeyInput({ ...keys, key: "a", metaKey: true })).toEqual({
      kind: "key",
      key: "Meta+a"
    });
    expect(browserKeyInput({ ...keys, key: "C", ctrlKey: true, shiftKey: true })).toEqual({
      kind: "key",
      key: "Control+Shift+c"
    });
    expect(browserKeyInput({ ...keys, key: "Shift", shiftKey: true })).toBeNull();
    expect(browserKeyInput({ ...keys, key: "F5" })).toBeNull();
  });

  it("turns copy and cut chords into clipboard inputs and leaves paste to the webview", () => {
    expect(browserKeyInput({ ...keys, key: "c", ctrlKey: true })).toEqual({ kind: "copy" });
    expect(browserKeyInput({ ...keys, key: "X", metaKey: true })).toEqual({ kind: "cut" });
    expect(browserKeyInput({ ...keys, key: "v", ctrlKey: true })).toBeNull();
    expect(browserClipboardChord({ ...keys, key: "v", metaKey: true })).toBe("paste");
    expect(browserClipboardChord({ ...keys, key: "v" })).toBeNull();
    expect(browserClipboardChord({ ...keys, key: "v", ctrlKey: true, altKey: true })).toBeNull();
    expect(browserClipboardChord({ ...keys, key: "v", ctrlKey: true, metaKey: true })).toBeNull();
  });
});

describe("AltGr and dead keys", () => {
  it("sends AltGr characters as text, however the platform reports the modifiers", () => {
    // Windows: AltGr arrives as Ctrl+Alt with the produced character as key.
    expect(browserKeyInput({ ...keys, key: "@", ctrlKey: true, altKey: true })).toEqual({
      kind: "text",
      text: "@"
    });
    expect(
      browserKeyInput({
        ...keys,
        key: "€",
        ctrlKey: true,
        altKey: true,
        getModifierState: (name) => name === "AltGraph"
      })
    ).toEqual({ kind: "text", text: "€" });
    expect(browserKeyInput({ ...keys, key: "ö", altKey: true })).toEqual({
      kind: "text",
      text: "ö"
    });
  });

  it("leaves dead keys to composition", () => {
    expect(browserKeyInput({ ...keys, key: "Dead" })).toBeNull();
    expect(browserKeyInput({ ...keys, key: "Process" })).toBeNull();
  });
});

describe("browserShortcut", () => {
  it("maps the usual browser chords with Ctrl or Cmd", () => {
    expect(browserShortcut({ ...keys, key: "l", ctrlKey: true })).toBe("address");
    expect(browserShortcut({ ...keys, key: "r", metaKey: true })).toBe("reload");
    expect(browserShortcut({ ...keys, key: "F5" })).toBe("reload");
    expect(browserShortcut({ ...keys, key: "f", ctrlKey: true })).toBe("find");
    expect(browserShortcut({ ...keys, key: "=", ctrlKey: true })).toBe("zoomIn");
    expect(browserShortcut({ ...keys, key: "+", ctrlKey: true, shiftKey: true })).toBe("zoomIn");
    expect(browserShortcut({ ...keys, key: "-", ctrlKey: true })).toBe("zoomOut");
    expect(browserShortcut({ ...keys, key: "0", ctrlKey: true })).toBe("zoomReset");
    expect(browserShortcut({ ...keys, key: "ArrowLeft", altKey: true })).toBe("back");
    expect(browserShortcut({ ...keys, key: "ArrowRight", altKey: true })).toBe("forward");
    expect(browserShortcut({ ...keys, key: "[", metaKey: true })).toBe("back");
  });

  it("offers a way out of the page and leaves everything else to it", () => {
    expect(browserShortcut({ ...keys, key: "F6", ctrlKey: true })).toBe("leavePage");
    expect(browserShortcut({ ...keys, key: "Escape", shiftKey: true })).toBe("leavePage");
    expect(browserShortcut({ ...keys, key: "Escape" })).toBeNull();
    expect(browserShortcut({ ...keys, key: "Tab" })).toBeNull();
    expect(browserShortcut({ ...keys, key: "a", ctrlKey: true })).toBeNull();
    expect(browserShortcut({ ...keys, key: "l", ctrlKey: true, shiftKey: true })).toBeNull();
    expect(browserShortcut({ ...keys, key: "ArrowLeft" })).toBeNull();
  });
});

describe("zoomStep", () => {
  it("walks the ladder and stops at both ends", () => {
    expect(zoomStep(1, 1)).toBe(1.1);
    expect(zoomStep(1, -1)).toBe(0.9);
    expect(zoomStep(1.1, -1)).toBe(1);
    expect(zoomStep(3, 1)).toBe(3);
    expect(zoomStep(0.5, -1)).toBe(0.5);
    expect(zoomStep(1.2, 1)).toBe(1.25);
  });
});

describe("devtools chord", () => {
  it("is Cmd/Ctrl + Alt + I on the physical key, and nothing else", () => {
    expect(browserShortcut({ ...keys, key: "i", ctrlKey: true, altKey: true })).toBe("devtools");
    expect(browserShortcut({ ...keys, key: "ˆ", code: "KeyI", metaKey: true, altKey: true })).toBe(
      "devtools"
    );
    expect(browserShortcut({ ...keys, key: "i", altKey: true })).toBeNull();
    expect(browserShortcut({ ...keys, key: "i", ctrlKey: true })).toBeNull();
    expect(
      browserShortcut({ ...keys, key: "i", ctrlKey: true, altKey: true, shiftKey: true })
    ).toBeNull();
  });
});
