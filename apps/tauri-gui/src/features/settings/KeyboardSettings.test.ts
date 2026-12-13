import { describe, expect, it } from "vitest";
import { APP_SHORTCUTS, shortcutLabel } from "../../application/app-menu-model.js";
import { KEYBOARD_SHORTCUT_DEFAULTS } from "./KeyboardSettings.js";

describe("KeyboardSettings defaults", () => {
  it("lists every shortcut of the catalog, once", () => {
    const ids = KEYBOARD_SHORTCUT_DEFAULTS.map((row) => row.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(expect.arrayContaining(["quickOpen", "increaseTextSize", "designFit"]));
  });

  it("formats mac and non-mac labels", () => {
    expect(shortcutLabel(APP_SHORTCUTS.findInChats, "macos")).toBe("⇧⌘F");
    expect(shortcutLabel(APP_SHORTCUTS.findInChats, "linux")).toBe("Ctrl+Shift+F");
    expect(shortcutLabel(APP_SHORTCUTS.toggleInspector, "macos")).toBe("⌥⌘I");
    expect(shortcutLabel(APP_SHORTCUTS.toggleInspector, "linux")).toBe("Ctrl+Alt+I");
    expect(shortcutLabel(APP_SHORTCUTS.toggleSidebar, "macos")).toBe("⌃⌘S");
    expect(shortcutLabel(APP_SHORTCUTS.designFit, "macos")).toBe("⌘9");
  });
});
