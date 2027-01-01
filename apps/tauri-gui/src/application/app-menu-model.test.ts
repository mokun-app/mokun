import { describe, expect, it } from "vitest";
import {
  APP_SHORTCUTS,
  buildAppMenu,
  matchesShortcut,
  platformShortcut,
  shortcutLabel,
  type AppMenuState
} from "./app-menu-model.js";

const state: AppMenuState = {
  platform: "windows",
  connected: true,
  incognitoAvailable: true,
  hasExportableMessages: false,
  generating: false,
  terminalVisible: false,
  inspectorAvailable: true,
  canvasOpen: false,
  canvasExpanded: false,
  activeFileRevealable: false,
  updatesAvailable: false,
  updateReadyVersion: null
};

function labels(section: ReturnType<typeof buildAppMenu>[number]): string[] {
  return section.entries.flatMap((entry) => (entry.kind === "item" ? [entry.label] : ["—"]));
}

describe("app menu model (Swift MokunMenuCommands)", () => {
  it("turns Check for updates into Restart to update while an update waits", () => {
    const help = labels(
      buildAppMenu({ ...state, updatesAvailable: true, updateReadyVersion: "0.2.0" }).find(
        (s) => s.id === "help"
      )!
    );
    expect(help).toContain("Restart to update to 0.2.0");
    expect(help).not.toContain("Check for updates…");
  });

  it("ends Restart to update with an ellipsis only when it opens the notes dialog", () => {
    const help = (updateReadyOpensDialog: boolean) =>
      labels(
        buildAppMenu({
          ...state,
          updatesAvailable: true,
          updateReadyVersion: "0.2.0",
          updateReadyOpensDialog
        }).find((s) => s.id === "help")!
      );
    expect(help(true)).toContain("Restart to update to 0.2.0…");
    expect(help(false)).toContain("Restart to update to 0.2.0");
  });

  it("offers Check for updates only on a copy that can update itself", () => {
    const help = (updatesAvailable: boolean) =>
      labels(buildAppMenu({ ...state, updatesAvailable }).find((s) => s.id === "help")!);
    expect(help(false)).not.toContain("Check for updates…");
    expect(help(true)).toEqual([
      "Keyboard shortcuts…",
      "Show welcome again…",
      "—",
      "Check for updates…",
      "About Mokun"
    ]);
  });

  it("mirrors the Swift File and Chat menus", () => {
    const [file, , , chat] = buildAppMenu(state);
    expect(labels(file!)).toEqual([
      "New chat",
      "New incognito chat",
      "Open folder…",
      "Go to file…",
      "—",
      "Export as Markdown…",
      "Export as HTML…",
      "Export as JSON…",
      "Export as PDF…",
      "—",
      "Settings…",
      "—",
      "Close"
    ]);
    expect(labels(chat!)).toEqual([
      "Search…",
      "Focus composer",
      "Choose a model",
      "Find in thread",
      "Find in chats or files",
      "Stop generation"
    ]);
  });

  it("disables exports without messages and Stop generation while idle", () => {
    const menu = buildAppMenu(state);
    const item = (command: string) =>
      menu
        .flatMap((section) => section.entries)
        .find((entry) => entry.kind === "item" && entry.command === command);
    expect(item("export-pdf")).toMatchObject({ enabled: false });
    expect(item("stop-generation")).toMatchObject({ enabled: false });
    const live = buildAppMenu({ ...state, hasExportableMessages: true, generating: true });
    expect(
      live.flatMap((s) => s.entries).find((e) => e.kind === "item" && e.command === "export-pdf")
    ).toMatchObject({ enabled: true });
  });

  it("labels shortcuts per platform", () => {
    expect(shortcutLabel(APP_SHORTCUTS.findInChats, "macos")).toBe("⇧⌘F");
    expect(shortcutLabel(APP_SHORTCUTS.toggleInspector, "macos")).toBe("⌥⌘I");
    expect(shortcutLabel(APP_SHORTCUTS.findInChats, "linux")).toBe("Ctrl+Shift+F");
    expect(shortcutLabel(APP_SHORTCUTS.toggleInspector, "windows")).toBe("Ctrl+Alt+I");
    expect(shortcutLabel(APP_SHORTCUTS.redo, "windows")).toBe("Ctrl+Y");
    expect(shortcutLabel(APP_SHORTCUTS.redo, "linux")).toBe("Ctrl+Shift+Z");
    expect(shortcutLabel(APP_SHORTCUTS.quickOpen, "macos")).toBe("⌘P");
    expect(shortcutLabel(APP_SHORTCUTS.quickOpen, "windows")).toBe("Ctrl+P");
    expect(shortcutLabel(APP_SHORTCUTS.searchEverything, "macos")).toBe("⌘K");
    expect(shortcutLabel(APP_SHORTCUTS.searchEverything, "linux")).toBe("Ctrl+K");
    expect(shortcutLabel(APP_SHORTCUTS.toggleSidebar, "macos")).toBe("⌃⌘S");
    // Ctrl-collapsing ⌃⌘S would steal Save; off macOS the sidebar is Ctrl+B (VS Code).
    expect(shortcutLabel(APP_SHORTCUTS.toggleSidebar, "linux")).toBe("Ctrl+B");
    expect(shortcutLabel(APP_SHORTCUTS.toggleSidebar, "windows")).toBe("Ctrl+B");
  });

  it("lists Toggle sidebar beside Toggle inspector in the View menu", () => {
    const view = buildAppMenu({
      platform: "linux",
      connected: true,
      incognitoAvailable: true,
      hasExportableMessages: false,
      generating: false,
      terminalVisible: false,
      inspectorAvailable: true,
      canvasOpen: false,
      canvasExpanded: false,
      activeFileRevealable: false,
      updatesAvailable: false,
      updateReadyVersion: null
    }).find((section) => section.id === "view");
    const commands = view?.entries.flatMap((entry) =>
      entry.kind === "item" ? [entry.command] : []
    );
    expect(commands?.slice(0, 8)).toEqual([
      "increase-text-size",
      "decrease-text-size",
      "default-text-size",
      "fit",
      "toggle-terminal",
      "toggle-changes",
      "toggle-sidebar",
      "toggle-inspector"
    ]);
  });

  it("treats Control as its own modifier next to Cmd (⌃⌘S)", () => {
    const mac = { ctrlKey: false, metaKey: true, shiftKey: false, altKey: false };
    const sidebar = APP_SHORTCUTS.toggleSidebar;
    expect(matchesShortcut({ ...mac, ctrlKey: true, key: "s", code: "KeyS" }, sidebar)).toBe(true);
    expect(matchesShortcut({ ...mac, key: "s", code: "KeyS" }, sidebar)).toBe(false);
    expect(
      matchesShortcut({ ...mac, ctrlKey: true, key: "n", code: "KeyN" }, APP_SHORTCUTS.newChat)
    ).toBe(false);
    const pc = { ctrlKey: true, metaKey: false, shiftKey: false, altKey: false };
    const pcSidebar = platformShortcut(sidebar, "linux");
    expect(matchesShortcut({ ...pc, key: "b", code: "KeyB" }, pcSidebar)).toBe(true);
    expect(matchesShortcut({ ...pc, key: "s", code: "KeyS" }, pcSidebar)).toBe(false);
  });

  it("matches physical keys under Shift/Alt and synthetic events without codes", () => {
    const base = { ctrlKey: true, metaKey: false, shiftKey: false, altKey: false };
    expect(
      matchesShortcut({ ...base, key: "!", code: "Digit1", shiftKey: true }, APP_SHORTCUTS.goToChat)
    ).toBe(true);
    expect(
      matchesShortcut(
        { ...base, key: "ˆ", code: "KeyI", altKey: true },
        APP_SHORTCUTS.toggleInspector
      )
    ).toBe(true);
    expect(matchesShortcut({ ...base, key: "n", code: "" }, APP_SHORTCUTS.newChat)).toBe(true);
    expect(
      matchesShortcut({ ...base, key: "n", code: "KeyN", shiftKey: true }, APP_SHORTCUTS.newChat)
    ).toBe(false);
    expect(
      matchesShortcut({ ...base, ctrlKey: false, key: "n", code: "KeyN" }, APP_SHORTCUTS.newChat)
    ).toBe(false);
  });
});
