/**
 * Application command menu — the Swift `MokunMenuCommands` set as one pure
 * model. macOS renders it natively (Rust `desktop.rs`); Windows/Linux render
 * it in-window (`AppMenu.tsx`) because a frameless window has no native menu
 * bar. Every item dispatches through the same command plane
 * (`useNativeShellWiring().dispatchCommand`) as the hotkeys and native menu.
 */

import type { DesktopPlatform } from "../domain/capabilities.js";
import type { MenuCommand } from "../infrastructure/tauri/desktop-menu.js";
import { uiText } from "../i18n/ui-text.js";
import { uiAction } from "../ui/actions/ui-actions.js";

export type AppCommand =
  | MenuCommand
  | "close-window"
  | "undo"
  | "redo"
  | "cut"
  | "copy"
  | "paste"
  | "select-all"
  | "toggle-terminal"
  | "toggle-changes"
  | "toggle-sidebar"
  | "toggle-inspector"
  | "toggle-canvas-expanded"
  | "close-canvas"
  | "reveal-active-file"
  | "go-to-chat"
  | "show-code"
  | "show-chat"
  | "show-design"
  | "focus-composer"
  | "choose-model"
  | "find-in-thread"
  | "find-in-chats"
  | "stop-generation"
  | "keyboard-shortcuts"
  | "quick-open"
  | "search-everything"
  | "increase-text-size"
  | "decrease-text-size"
  | "default-text-size"
  | "fit"
  | "check-for-updates"
  | "restart-to-update"
  | "about";

/** The zoom step each text-size / Fit command and chord means (`zoomKeyOf`'s vocabulary). */
export const ZOOM_COMMANDS = {
  in: "increase-text-size",
  out: "decrease-text-size",
  reset: "default-text-size",
  fit: "fit"
} as const satisfies Record<string, AppCommand>;

/**
 * `mod` is the platform primary modifier (Cmd on macOS, Ctrl elsewhere);
 * `ctrl` is the physical Control key (Swift `.control`). Off macOS the two
 * collapse into one Ctrl, exactly like the Swift default spec translated.
 */
type Mod = "mod" | "ctrl" | "shift" | "alt";

export interface ShortcutSpec {
  key: string;
  mods: readonly Mod[];
  /**
   * Replacement off macOS when collapsing Control into Ctrl would collide with
   * a platform convention (⌃⌘S would become Ctrl+S, which means Save).
   */
  offMac?: { key: string; mods: readonly Mod[] };
}

/** The spec a platform actually binds and displays. */
export function platformShortcut(spec: ShortcutSpec, platform: DesktopPlatform): ShortcutSpec {
  return platform === "macos" || !spec.offMac ? spec : spec.offMac;
}

export interface AppMenuItem {
  kind: "item";
  command: AppCommand;
  label: string;
  shortcut?: ShortcutSpec;
  enabled: boolean;
}

export type AppMenuEntry = AppMenuItem | { kind: "separator"; id: string };

export interface AppMenuSection {
  id: "file" | "edit" | "view" | "chat" | "help";
  label: string;
  entries: AppMenuEntry[];
}

export interface AppMenuState {
  platform: DesktopPlatform;
  connected: boolean;
  /** The Chat tab: the one surface that can start an incognito chat. */
  incognitoAvailable: boolean;
  hasExportableMessages: boolean;
  generating: boolean;
  terminalVisible: boolean;
  inspectorAvailable: boolean;
  canvasOpen: boolean;
  canvasExpanded: boolean;
  /** The code surface has an editor file the explorer can reveal. */
  activeFileRevealable: boolean;
  /** This copy can update itself (`capabilities.autoUpdate`). */
  updatesAvailable: boolean;
  /** A staged update waiting for a restart (its shown version), else null. */
  updateReadyVersion: string | null;
  /** The staged update has release notes: the command opens a dialog first. */
  updateReadyOpensDialog?: boolean;
}

/** `contracts/shortcuts.json` with Cmd → the platform primary modifier; keys are its ids. */
export const APP_SHORTCUTS = {
  newChat: { key: "N", mods: ["mod"] },
  /** Chat tab only. */
  newIncognitoChat: { key: "N", mods: ["mod", "shift"] },
  openFolder: { key: "O", mods: ["mod"] },
  settings: { key: ",", mods: ["mod"] },
  closeWindow: { key: "W", mods: ["mod"] },
  undo: { key: "Z", mods: ["mod"] },
  redo: { key: "Z", mods: ["mod", "shift"] },
  cut: { key: "X", mods: ["mod"] },
  copy: { key: "C", mods: ["mod"] },
  paste: { key: "V", mods: ["mod"] },
  selectAll: { key: "A", mods: ["mod"] },
  toggleTerminal: { key: "`", mods: ["mod"] },
  toggleChanges: { key: "D", mods: ["mod", "shift"] },
  /** Swift ⌃⌘S (`MokunHotKeyID.toggleSidebar`); Ctrl+B (VS Code) off macOS. */
  toggleSidebar: { key: "S", mods: ["mod", "ctrl"], offMac: { key: "B", mods: ["mod"] } },
  toggleInspector: { key: "I", mods: ["mod", "alt"] },
  goToChat: { key: "1", mods: ["mod", "shift"] },
  /** Code / Chat / Design tabs; the search palette's own ⌘1-3 jumps win while it is open. */
  showCode: { key: "1", mods: ["mod"] },
  showChat: { key: "2", mods: ["mod"] },
  showDesign: { key: "3", mods: ["mod"] },
  focusComposer: { key: "L", mods: ["mod"] },
  chooseModel: { key: "M", mods: ["mod", "shift"] },
  findInThread: { key: "F", mods: ["mod"] },
  findInChats: { key: "F", mods: ["mod", "shift"] },
  stopGeneration: { key: ".", mods: ["mod"] },
  /** Quick Open (VS Code / Cursor Go to File). */
  quickOpen: { key: "P", mods: ["mod"] },
  /** The search palette over chats, projects and files (Swift `searchEverything`). */
  searchEverything: { key: "K", mods: ["mod"] },
  increaseTextSize: { key: "+", mods: ["mod"] },
  decreaseTextSize: { key: "-", mods: ["mod"] },
  resetTextSize: { key: "0", mods: ["mod"] },
  /** Chat text has no fit: a page pane's alone. */
  designFit: { key: "9", mods: ["mod"] },
  /** The open design's modes: bare keys, the page's own while a text field or the page has focus. */
  designModeEdit: { key: "V", mods: [] },
  designModeComment: { key: "C", mods: [] },
  designModeOperate: { key: "B", mods: [] }
} as const satisfies Record<string, ShortcutSpec>;

/** "⇧⌘F" on macOS, "Ctrl+Shift+F" elsewhere (Windows redo reads Ctrl+Y). */
export function shortcutLabel(rawSpec: ShortcutSpec, platform: DesktopPlatform): string {
  const spec = platformShortcut(rawSpec, platform);
  if (platform === "macos") {
    const glyph = { ctrl: "⌃", alt: "⌥", shift: "⇧", mod: "⌘" } as const;
    const order: Mod[] = ["ctrl", "alt", "shift", "mod"];
    return (
      order
        .filter((mod) => spec.mods.includes(mod))
        .map((mod) => glyph[mod])
        .join("") + spec.key
    );
  }
  if (platform === "windows" && spec === APP_SHORTCUTS.redo) return `${uiText("nav.keys.ctrl")}+Y`;
  const words = {
    mod: uiText("nav.keys.ctrl"),
    ctrl: uiText("nav.keys.ctrl"),
    shift: uiText("nav.keys.shift"),
    alt: uiText("nav.keys.alt")
  };
  const order: Mod[] = ["mod", "ctrl", "shift", "alt"];
  return [
    ...new Set(order.filter((mod) => spec.mods.includes(mod)).map((mod) => words[mod])),
    spec.key
  ].join("+");
}

/** A key as hint text: the glyph on a Mac keyboard, the key's name on Windows and Linux. */
export function keyCapLabel(key: "enter" | "tab" | "esc", platform: DesktopPlatform): string {
  if (platform === "macos") return { enter: "↵", tab: "⇥", esc: "esc" }[key];
  return uiText(`nav.keys.${key}`);
}

/** The window-wide chrome hotkeys, spec → command (`closeWindow` is added where the window has controls). */
export const GLOBAL_HOTKEYS: ReadonlyArray<readonly [ShortcutSpec, AppCommand]> = [
  [APP_SHORTCUTS.settings, "settings"],
  [APP_SHORTCUTS.findInThread, "find-in-thread"],
  [APP_SHORTCUTS.findInChats, "find-in-chats"],
  [APP_SHORTCUTS.newChat, "new-chat"],
  [APP_SHORTCUTS.newIncognitoChat, "new-incognito-chat"],
  [APP_SHORTCUTS.stopGeneration, "stop-generation"],
  [APP_SHORTCUTS.toggleTerminal, "toggle-terminal"],
  [APP_SHORTCUTS.toggleChanges, "toggle-changes"],
  [APP_SHORTCUTS.openFolder, "open-folder"],
  [APP_SHORTCUTS.toggleSidebar, "toggle-sidebar"],
  [APP_SHORTCUTS.toggleInspector, "toggle-inspector"],
  [APP_SHORTCUTS.goToChat, "go-to-chat"],
  [APP_SHORTCUTS.showCode, "show-code"],
  [APP_SHORTCUTS.showChat, "show-chat"],
  [APP_SHORTCUTS.showDesign, "show-design"],
  [APP_SHORTCUTS.focusComposer, "focus-composer"],
  [APP_SHORTCUTS.chooseModel, "choose-model"],
  [APP_SHORTCUTS.quickOpen, "quick-open"],
  [APP_SHORTCUTS.searchEverything, "search-everything"]
];

/**
 * Extra chords off macOS for commands whose menu chord some layouts cannot type: the backtick is
 * a dead key on German / French keyboards and Ctrl+Alt is AltGr on many Windows layouts.
 */
export const OFF_MAC_ALIAS_HOTKEYS: ReadonlyArray<readonly [ShortcutSpec, AppCommand]> = [
  [{ key: "J", mods: ["mod"] }, "toggle-terminal"],
  [{ key: "B", mods: ["mod", "shift"] }, "toggle-inspector"]
];

/** True when `event` matches `spec` (primary modifier = Ctrl or Cmd). */
export function matchesShortcut(
  event: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">,
  spec: ShortcutSpec
): boolean {
  const wantsMod = spec.mods.includes("mod");
  if (wantsMod !== (event.ctrlKey || event.metaKey)) return false;
  // Control is a distinct modifier only where Cmd is the primary one: ⌃⌘S
  // needs both keys, and a Cmd shortcut pressed with Control is not a match.
  const wantsCtrl = spec.mods.includes("ctrl");
  if (wantsCtrl && !event.ctrlKey) return false;
  if (!wantsCtrl && event.ctrlKey && event.metaKey) return false;
  if (spec.mods.includes("shift") !== event.shiftKey) return false;
  if (spec.mods.includes("alt") !== event.altKey) return false;
  // Shift/Alt change `key` ("!" for Shift+1, "ˆ" for Alt+I) — prefer the
  // physical code, fall back to the key for synthetic events without one.
  if (/^[A-Z]$/.test(spec.key)) {
    return event.code === `Key${spec.key}` || event.key.toUpperCase() === spec.key;
  }
  if (/^[0-9]$/.test(spec.key)) return event.code === `Digit${spec.key}` || event.key === spec.key;
  return event.key === spec.key;
}

function item(
  command: AppCommand,
  label: string,
  enabled: boolean,
  shortcut?: ShortcutSpec
): AppMenuItem {
  return { kind: "item", command, label, enabled, ...(shortcut ? { shortcut } : {}) };
}

function terminalTitle(state: AppMenuState): string {
  return uiText(state.terminalVisible ? "nav.menu.hideTerminal" : "nav.menu.showTerminal");
}

function chatSection(state: AppMenuState): AppMenuSection {
  const s = APP_SHORTCUTS;
  return {
    id: "chat",
    label: uiText("nav.menu.chat"),
    entries: [
      item("search-everything", uiText("nav.menu.search"), state.connected, s.searchEverything),
      item("focus-composer", uiText("nav.menu.focusComposer"), true, s.focusComposer),
      item("choose-model", uiText("nav.menu.chooseModel"), true, s.chooseModel),
      item("find-in-thread", uiText("nav.menu.findInThread"), true, s.findInThread),
      item("find-in-chats", uiText("nav.menu.findInChats"), true, s.findInChats),
      item("stop-generation", uiText("nav.menu.stopGeneration"), state.generating, s.stopGeneration)
    ]
  };
}

export function buildAppMenu(state: AppMenuState): AppMenuSection[] {
  const s = APP_SHORTCUTS;
  const exportable = state.hasExportableMessages;
  return [
    {
      id: "file",
      label: uiText("nav.menu.file"),
      entries: [
        item("new-chat", uiText("nav.menu.newChat"), state.connected, s.newChat),
        item(
          "new-incognito-chat",
          uiText("nav.menu.newIncognitoChat"),
          state.connected && state.incognitoAvailable,
          s.newIncognitoChat
        ),
        item("open-folder", uiText("nav.menu.openFolder"), true, s.openFolder),
        item("quick-open", uiText("nav.menu.quickOpen"), true, s.quickOpen),
        { kind: "separator", id: "file-1" },
        item("export-markdown", uiText("nav.menu.exportMarkdown"), exportable),
        item("export-html", uiText("nav.menu.exportHtml"), exportable),
        item("export-json", uiText("nav.menu.exportJson"), exportable),
        item("export-pdf", uiText("nav.menu.exportPdf"), exportable),
        { kind: "separator", id: "file-2" },
        item("settings", uiText("nav.menu.settings"), true, s.settings),
        { kind: "separator", id: "file-3" },
        item("close-window", uiText("nav.menu.close"), true, s.closeWindow)
      ]
    },
    {
      id: "edit",
      label: uiText("nav.menu.edit"),
      entries: [
        item("undo", uiText("nav.menu.undo"), true, s.undo),
        item("redo", uiText("nav.menu.redo"), true, s.redo),
        { kind: "separator", id: "edit-1" },
        item("cut", uiText("nav.menu.cut"), true, s.cut),
        item("copy", uiText("nav.menu.copy"), true, s.copy),
        item("paste", uiText("nav.menu.paste"), true, s.paste),
        { kind: "separator", id: "edit-2" },
        item("select-all", uiText("nav.menu.selectAll"), true, s.selectAll)
      ]
    },
    {
      id: "view",
      label: uiText("nav.menu.view"),
      entries: [
        item("increase-text-size", uiText("nav.menu.increaseTextSize"), true, s.increaseTextSize),
        item("decrease-text-size", uiText("nav.menu.decreaseTextSize"), true, s.decreaseTextSize),
        item("default-text-size", uiText("nav.menu.defaultTextSize"), true, s.resetTextSize),
        item("fit", uiText("nav.menu.fit"), true, s.designFit),
        { kind: "separator", id: "view-0" },
        item("toggle-terminal", terminalTitle(state), true, s.toggleTerminal),
        item("toggle-changes", uiText("nav.menu.toggleChanges"), true, s.toggleChanges),
        item("toggle-sidebar", uiText("nav.menu.toggleSidebar"), true, s.toggleSidebar),
        item(
          "toggle-inspector",
          uiText("nav.menu.toggleInspector"),
          state.inspectorAvailable,
          s.toggleInspector
        ),
        item(
          "toggle-canvas-expanded",
          uiAction("pane.fill", state.canvasExpanded).label,
          state.canvasOpen
        ),
        item("close-canvas", uiText("nav.menu.closeCanvas"), state.canvasOpen),
        { kind: "separator", id: "view-1" },
        item("go-to-chat", uiText("nav.menu.goToChat"), true, s.goToChat),
        item("show-code", uiText("nav.menu.showCode"), true, s.showCode),
        item("show-chat", uiText("nav.menu.showChat"), true, s.showChat),
        item("show-design", uiText("nav.menu.showDesign"), true, s.showDesign),
        item("reveal-active-file", uiText("nav.menu.revealActiveFile"), state.activeFileRevealable)
      ]
    },
    chatSection(state),
    {
      id: "help",
      label: uiText("nav.menu.help"),
      entries: [
        item("keyboard-shortcuts", uiText("nav.menu.keyboardShortcuts"), true),
        item("show-onboarding", uiText("nav.menu.showOnboarding"), true),
        { kind: "separator", id: "help-1" },
        ...(state.updateReadyVersion
          ? [
              item(
                "restart-to-update",
                uiText("nav.menu.restartToUpdate", { version: state.updateReadyVersion }) +
                  (state.updateReadyOpensDialog ? "…" : ""),
                true
              )
            ]
          : state.updatesAvailable
            ? [item("check-for-updates", uiText("nav.menu.checkForUpdates"), true)]
            : []),
        item("about", uiText("nav.menu.about"), true)
      ]
    }
  ];
}

/** True when `event` is one of the window-wide hotkeys (a focused page lets those through to the app). */
export function isAppHotkey(
  event: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">,
  platform: DesktopPlatform
): boolean {
  // Mod+F inside a focused page belongs to the page, not to the thread.
  const specs = [...GLOBAL_HOTKEYS, ...(platform === "macos" ? [] : OFF_MAC_ALIAS_HOTKEYS)]
    .filter(([, command]) => command !== "find-in-thread")
    .map(([spec]) => spec);
  return [...specs, APP_SHORTCUTS.closeWindow].some((spec) =>
    matchesShortcut(event, platformShortcut(spec, platform))
  );
}
