import { describe, expect, it } from "vitest";
import {
  INITIAL_APP_SHELL,
  initialAppShell,
  persistInspectorMode,
  persistSurface,
  persistTheme,
  readPersistedInspectorMode,
  readPersistedSurface,
  readPersistedTheme,
  persistSidebarMode,
  readPersistedSidebarMode,
  shellCanvasClosed,
  shellCanvasExpandedSet,
  shellCanvasFocusTaken,
  shellCanvasOpened,
  shellCanvasSessionSelected,
  shellBrowserExpandedSet,
  shellBrowserSet,
  shellCompanion,
  shellCompanionFocusSet,
  shellEditorSet,
  shellInspectorKeptBesideSettled,
  shellInspectorModeSet,
  shellLayoutInput,
  shellModalDismissed,
  shellSurfaceSelected,
  shellThemeSet
} from "./app-shell-store.js";
import { persistShellWidth, readPersistedWidths, shellColumnWidthSet } from "./shell-widths.js";
import {
  shellProjectPresented,
  shellSettingsLanded,
  shellSettingsPresented
} from "./settings-shell.js";
import { DEFAULT_SETTINGS_LANDING, appLanding } from "./settings-destination.js";
import { shellChatDestinationOpened } from "./chat-destination.js";
import { shellClientSurfaceSelected, shellDesignProjectOpened } from "./design-shell.js";
import { resolveShellLayout } from "./derived/shell-layout.js";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string): string | null => map.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      map.set(key, value);
    },
    removeItem: (key: string): void => {
      map.delete(key);
    }
  };
}

describe("app-shell-store", () => {
  it("persists and restores the theme preference, ignoring unknown values", () => {
    const storage = memoryStorage();
    expect(readPersistedTheme(storage)).toBe("system");
    persistTheme("dark", storage);
    expect(readPersistedTheme(storage)).toBe("dark");
    expect(initialAppShell(storage).themePreference).toBe("dark");
    expect(initialAppShell(storage).theme).toBe("dark");
    storage.setItem("mokun.theme", '"purple"');
    expect(readPersistedTheme(storage)).toBe("system");
  });

  it("persists and restores the inspector mode, ignoring unknown values", () => {
    const storage = memoryStorage();
    expect(readPersistedInspectorMode(storage)).toBe("auto");
    persistInspectorMode("hidden", storage);
    expect(readPersistedInspectorMode(storage)).toBe("hidden");
    expect(initialAppShell(storage).inspectorMode).toBe("hidden");
    storage.setItem("mokun.inspectorMode", '"nope"');
    expect(readPersistedInspectorMode(storage)).toBe("auto");
  });

  it("persists and restores the runtime surface, ignoring unknown values", () => {
    const storage = memoryStorage();
    expect(readPersistedSurface(storage)).toBe("code");
    persistSurface("chat", storage);
    expect(readPersistedSurface(storage)).toBe("chat");
    expect(initialAppShell(storage).surface).toBe("chat");
    storage.setItem("mokun.surface", '"weird"');
    expect(readPersistedSurface(storage)).toBe("code");
  });

  it("switches theme once (resolving system) and ignores repeats by reference", () => {
    const dark = shellThemeSet(INITIAL_APP_SHELL, "dark", false);
    expect(dark.theme).toBe("dark");
    expect(dark.themePreference).toBe("dark");
    expect(shellThemeSet(dark, "dark", false)).toBe(dark);
    const systemDark = shellThemeSet(INITIAL_APP_SHELL, "system", true);
    expect(systemDark.theme).toBe("dark");
    expect(systemDark.themePreference).toBe("system");
  });

  it("persists and restores the sidebar mode and dragged widths", () => {
    const storage = memoryStorage();
    expect(readPersistedSidebarMode(storage)).toBe("auto");
    persistSidebarMode("hidden", storage);
    expect(initialAppShell(storage).sidebarMode).toBe("hidden");
    storage.setItem("mokun.sidebarMode", '"sideways"');
    expect(readPersistedSidebarMode(storage)).toBe("auto");

    expect(readPersistedWidths(storage)).toEqual({
      sidebar: null,
      inspector: null,
      canvas: null,
      editor: null,
      browser: null,
      designPreview: null,
      changes: null
    });
    persistShellWidth("sidebar", 301.4, storage);
    persistShellWidth("canvas", 640, storage);
    expect(storage.getItem("mokun.sidebarWidth")).toBe("301");
    expect(storage.getItem("mokun.canvasSplitWidth")).toBe("640");
    expect(initialAppShell(storage).widths).toMatchObject({ sidebar: 301, canvas: 640 });
    persistShellWidth("canvas", null, storage);
    expect(storage.getItem("mokun.canvasSplitWidth")).toBeNull();
    storage.setItem("mokun.inspectorWidth", '"wide"');
    expect(readPersistedWidths(storage).inspector).toBeNull();
  });

  it("keeps the room a companion's width was dragged in, and hands it to the resolver", () => {
    const storage = memoryStorage();
    persistShellWidth("browser", 900, storage, 1648.4);
    expect(initialAppShell(storage).rooms).toEqual({ browser: 1648 });
    const dragged = shellColumnWidthSet(INITIAL_APP_SHELL, "canvas", 900, 1648);
    const open = shellCanvasOpened(shellSurfaceSelected(dragged, "chat"), "s1");
    expect(shellLayoutInput(open, 1920)).toMatchObject({
      companionWidth: 900,
      companionRoom: 1648
    });
    expect(shellColumnWidthSet(open, "canvas", null).rooms).toEqual({});
    persistShellWidth("browser", null, storage);
    expect(initialAppShell(storage).rooms).toEqual({});
  });

  it("presents dialogs and ignores repeats by reference", () => {
    const settings = shellSettingsPresented(INITIAL_APP_SHELL);
    expect(settings.modal).toEqual({ kind: "settings" });
    expect(shellSettingsPresented(settings)).toBe(settings);
    expect(shellModalDismissed(settings).modal).toBeNull();
    expect(shellModalDismissed(INITIAL_APP_SHELL)).toBe(INITIAL_APP_SHELL);
    // Library is a chat destination, not a dialog: the open dialog stays.
    const library = shellChatDestinationOpened(settings, "library");
    expect(library.modal).toEqual({ kind: "settings" });
    expect(library.chatDestination).toEqual({ page: "library" });
  });

  it("opens Settings on a project pane (Security on the app's Shell page), and keeps the page across a surface switch", () => {
    const memory = shellProjectPresented(INITIAL_APP_SHELL, "memory");
    expect(memory.modal).toEqual({ kind: "settings" });
    expect(memory.settingsLanding).toEqual({ destination: { kind: "project", pane: "memory" } });
    const security = shellProjectPresented(INITIAL_APP_SHELL, "security");
    expect(security.settingsLanding).toEqual(appLanding("shell"));
    const switched = shellSurfaceSelected(memory, "chat");
    expect(switched.modal).toEqual({ kind: "settings" });
    expect(switched.settingsLanding).toBe(memory.settingsLanding);
  });

  it("opens the Settings row on the last page: an app category or a project pane", () => {
    const shell = shellSettingsLanded(INITIAL_APP_SHELL, appLanding("backup"));
    expect(shellSettingsPresented(shell).settingsLanding).toEqual(appLanding("backup"));
    const project = shellProjectPresented(shellModalDismissed(shell), "mcp");
    expect(shellSettingsPresented(shellModalDismissed(project)).settingsLanding).toBe(
      project.settingsLanding
    );
    expect(shellSettingsPresented(INITIAL_APP_SHELL).settingsLanding).toEqual(
      DEFAULT_SETTINGS_LANDING
    );
  });

  it("hands the Canvas page the keyboard for each open, once", () => {
    const chat = shellSurfaceSelected(shellCompanionFocusSet(INITIAL_APP_SHELL, "chat"), "chat");
    const byUser = shellCanvasOpened(chat, "s1", "artifacts/a.html");
    expect(byUser.canvasWantsFocus).toBe(true);
    expect(shellCanvasFocusTaken(byUser).canvasWantsFocus).toBe(false);
    // Opening the page that is already shown asks again.
    expect(
      shellCanvasOpened(shellCanvasFocusTaken(byUser), "s1", "artifacts/a.html").canvasWantsFocus
    ).toBe(true);
    // The wish does not follow a session switch or a close.
    expect(shellCanvasSessionSelected(byUser, "s2").canvasWantsFocus).toBe(false);
    expect(shellCanvasClosed(byUser, "s1").canvasWantsFocus).toBe(false);
  });

  it("opens companions in front and drops the canvas expansion on close", () => {
    const chat = shellSurfaceSelected(shellCompanionFocusSet(INITIAL_APP_SHELL, "chat"), "chat");
    const open = shellCanvasOpened(chat, "s1", "artifacts/board.html");
    expect(open.canvasOpen).toBe(true);
    expect(open.canvasPath).toBe("artifacts/board.html");
    expect(open.companionFocus).toBe("companion");
    expect(shellCanvasOpened(open, "s1")).toBe(open);
    expect(shellCanvasOpened(open, "s1", "artifacts/other.html").canvasPath).toBe(
      "artifacts/other.html"
    );
    const expanded = shellCanvasExpandedSet(open, "s1", true);
    const closed = shellCanvasClosed(expanded, "s1");
    expect(closed.canvasOpen).toBe(false);
    expect(closed.canvasExpanded).toBe(false);

    const settings = shellSettingsPresented(shellCompanionFocusSet(INITIAL_APP_SHELL, "chat"));
    const editor = shellEditorSet(settings, true);
    expect(editor).toMatchObject({ editorOpen: true, modal: null, companionFocus: "companion" });
    expect(shellEditorSet(editor, true)).toBe(editor);
    expect(shellEditorSet(editor, false).editorOpen).toBe(false);
  });

  it("lets the browser hold the companion slot over canvas and editor", () => {
    const chat = shellSurfaceSelected(INITIAL_APP_SHELL, "chat");
    const canvas = shellCanvasOpened(chat, "s1", "artifacts/a.html");
    const browser = shellBrowserSet(shellCompanionFocusSet(canvas, "chat"), true);
    expect(shellCompanion(browser)).toBe("browser");
    expect(browser.companionFocus).toBe("companion");
    expect(shellBrowserSet(browser, true)).toBe(browser);
    // Closing returns the slot to the canvas that stayed open underneath.
    expect(shellCompanion(shellBrowserSet(browser, false))).toBe("canvas");
    // Opening the canvas (even the same pin) or a file takes the slot back.
    expect(shellCanvasOpened(browser, "s1").browserOpen).toBe(false);
    const code = shellBrowserSet(shellSurfaceSelected(INITIAL_APP_SHELL, "code"), true);
    expect(shellLayoutInput(code, 1470)).toMatchObject({ companion: "browser" });
    expect(shellEditorSet(code, true)).toMatchObject({ editorOpen: true, browserOpen: false });
    const sized = shellColumnWidthSet(code, "browser", 600);
    expect(shellLayoutInput(sized, 1470)).toMatchObject({
      companion: "browser",
      companionWidth: 600
    });
  });

  it("lets the open browser fill the detail and drops that when it closes", () => {
    const code = shellSurfaceSelected(INITIAL_APP_SHELL, "code");
    expect(shellBrowserExpandedSet(code, true)).toBe(code); // nothing to expand
    const open = shellBrowserSet(code, true);
    const full = shellBrowserExpandedSet(open, true);
    expect(shellLayoutInput(full, 1470)).toMatchObject({
      companion: "browser",
      companionExpanded: true
    });
    expect(shellBrowserSet(full, false).browserExpanded).toBe(false);
    expect(shellEditorSet(full, true).browserExpanded).toBe(false);
    // The canvas's own Expand does not leak into the browser and back.
    expect(shellLayoutInput(shellBrowserExpandedSet(full, false), 1470).companionExpanded).toBe(
      false
    );
  });

  it("has no inspector in the Design tab, and fill mode takes the design tree with it", () => {
    const base = shellDesignProjectOpened(
      shellClientSurfaceSelected(INITIAL_APP_SHELL, "design"),
      "site"
    );
    const open = {
      ...base,
      designPanels: { sidebarMode: "auto" as const, inspectorMode: "auto" as const }
    };
    expect(shellLayoutInput(open, 1470)).toMatchObject({
      supportsInspector: false,
      sidebarMode: "auto"
    });
    const filled = shellBrowserExpandedSet(open, true);
    expect(shellLayoutInput(filled, 1470)).toMatchObject({
      sidebarMode: "hidden",
      companionExpanded: true
    });
    // Leaving fill mode brings the tree back; Chat keeps its inspector.
    expect(shellLayoutInput(shellBrowserExpandedSet(filled, false), 1470).sidebarMode).toBe("auto");
    expect(shellLayoutInput(shellSurfaceSelected(INITIAL_APP_SHELL, "chat"), 1470)).toMatchObject({
      supportsInspector: true
    });
  });

  it("has no inspector on a destination page of the Chat tab and keeps the user's choice for the chat", () => {
    const chat = shellSurfaceSelected(INITIAL_APP_SHELL, "chat");
    const library = { ...chat, chatDestination: { page: "library" as const } };
    expect(shellLayoutInput(library, 1470).supportsInspector).toBe(false);
    const home = {
      ...chat,
      chatDestination: { page: "projectHome" as const, projectId: "p1", tab: "chats" as const }
    };
    expect(shellLayoutInput(home, 1470).supportsInspector).toBe(false);
    expect(shellLayoutInput({ ...library, chatDestination: null }, 1470)).toMatchObject({
      supportsInspector: true,
      inspectorMode: chat.inspectorMode
    });
  });

  it("scopes the canvas per session: a switch parks the pin and restores the other chat's", () => {
    const chat = shellSurfaceSelected(INITIAL_APP_SHELL, "chat");
    let state = shellCanvasOpened(chat, "s1", "artifacts/board.html");
    state = shellCanvasExpandedSet(state, "s1", true);
    // Switching to a session without a canvas closes it — the old path never
    // pairs with the new session id.
    state = shellCanvasSessionSelected(state, "s2");
    expect(state).toMatchObject({
      canvasSessionId: "s2",
      canvasOpen: false,
      canvasPath: null,
      canvasExpanded: false
    });
    expect(shellCompanion(state)).toBe("none");
    expect(shellCanvasSessionSelected(state, "s2")).toBe(state);
    state = shellCanvasOpened(state, "s2", "library/plan.html");
    state = shellCanvasClosed(state, "s2");
    // Back to s1: its canvas returns as it was left.
    state = shellCanvasSessionSelected(state, "s1");
    expect(state).toMatchObject({
      canvasOpen: true,
      canvasPath: "artifacts/board.html",
      canvasExpanded: true
    });
    expect(state.canvasBySession).toEqual({
      s2: { path: "library/plan.html", open: false, expanded: false }
    });
    // Reopening s2 keeps its pin; an action for another session switches first.
    state = shellCanvasOpened(state, "s2");
    expect(state).toMatchObject({ canvasSessionId: "s2", canvasPath: "library/plan.html" });
    expect(state.canvasBySession.s1?.path).toBe("artifacts/board.html");
    // No session: nothing to pin.
    const none = shellCanvasOpened(chat, null, "artifacts/x.html");
    expect(none.canvasOpen).toBe(false);
  });

  it("derives the companion from the surface: the editor only in code, the canvas in both", () => {
    const canvas = shellCanvasOpened(shellSurfaceSelected(INITIAL_APP_SHELL, "chat"), "s1");
    expect(shellCompanion(canvas)).toBe("canvas");
    // A dialog floats above the chat; it never hides the companion.
    expect(shellCompanion(shellSettingsPresented(canvas))).toBe("canvas");
    const editor = shellEditorSet(INITIAL_APP_SHELL, true);
    expect(shellCompanion(editor)).toBe("editor");
    expect(shellCompanion(shellSurfaceSelected(editor, "chat"))).toBe("none");
  });

  it("lets code mode open a page in the canvas in front of the editor and take the slot back", () => {
    const editor = shellEditorSet(INITIAL_APP_SHELL, true);
    const page = shellCanvasOpened(editor, "s1", "/repo/.mokun/mockups/home/index.html");
    // The canvas stands in front; the editor keeps its tabs underneath.
    expect(shellCompanion(page)).toBe("canvas");
    expect(page.editorOpen).toBe(true);
    expect(shellLayoutInput(page, 1470)).toMatchObject({ companion: "canvas", surface: "code" });
    // Closing the canvas returns the slot to the editor.
    expect(shellCompanion(shellCanvasClosed(page, "s1"))).toBe("editor");
    // Opening a file (even with the editor already open) takes the slot back and
    // drops the canvas's expansion; the pin stays for reopening.
    const expanded = shellCanvasExpandedSet(page, "s1", true);
    const back = shellEditorSet(expanded, true);
    expect(shellCompanion(back)).toBe("editor");
    expect(back).toMatchObject({
      canvasOpen: false,
      canvasExpanded: false,
      canvasPath: "/repo/.mokun/mockups/home/index.html"
    });
    expect(shellEditorSet(back, true)).toBe(back);
    // Without an open editor the canvas is the whole companion; closing leaves none.
    const alone = shellCanvasOpened(INITIAL_APP_SHELL, "s1", "/repo/a.html");
    expect(shellCompanion(alone)).toBe("canvas");
    expect(shellCompanion(shellCanvasClosed(alone, "s1"))).toBe("none");
  });

  it("feeds the resolver with persisted widths, per-kind companion width and focus", () => {
    let state = shellSurfaceSelected(INITIAL_APP_SHELL, "chat");
    state = shellColumnWidthSet(state, "sidebar", 300);
    state = shellColumnWidthSet(state, "canvas", 600);
    state = shellColumnWidthSet(state, "editor", 400);
    state = shellCanvasOpened(state, "s1");
    expect(shellColumnWidthSet(state, "sidebar", 300)).toBe(state);
    const input = shellLayoutInput(state, 1600);
    expect(input).toMatchObject({
      windowWidth: 1600,
      sidebarWidth: 300,
      companion: "canvas",
      companionWidth: 600,
      companionExpanded: false,
      companionFocus: "companion",
      detailMinimumWidth: 420
    });
    expect(input.inspectorWidth).toBeUndefined();
    const layout = resolveShellLayout(input);
    expect(layout.companion.presentation).toBe("split");
    expect(layout.companion.companionWidth).toBe(600);
    expect(shellLayoutInput(shellSettingsPresented(state), 1600)).toMatchObject({
      companion: "canvas",
      detailMinimumWidth: 420
    });
    const expanded = shellLayoutInput(shellCanvasExpandedSet(state, "s1", true), 1600);
    expect(expanded.companionExpanded).toBe(true);
    // Chat surface: an open Canvas retires even a forced inspector...
    const persisted = { ...state, inspectorMode: "shown" as const };
    expect(shellLayoutInput(persisted, 1600).surface).toBe("chat");
    expect(resolveShellLayout(shellLayoutInput(persisted, 1600)).showsRightInspector).toBe(false);
  });

  it("keeps an inspector the user reopens beside the companion until it closes", () => {
    const chat = shellSurfaceSelected(INITIAL_APP_SHELL, "chat");
    const canvas = shellCanvasOpened(chat, "s1");
    // ...until the user reopens it beside the Canvas: the last word wins.
    const kept = shellInspectorModeSet(canvas, "shown");
    expect(kept.inspectorKeptBeside).toBe("canvas");
    expect(shellLayoutInput(kept, 1600).inspectorBesideCompanion).toBe(true);
    expect(resolveShellLayout(shellLayoutInput(kept, 1600)).showsRightInspector).toBe(true);
    // Re-choosing "shown" while already shown still records the companion.
    expect(
      shellInspectorModeSet({ ...canvas, inspectorMode: "shown" }, "shown").inspectorKeptBeside
    ).toBe("canvas");
    // Hiding drops it; a choice without a companion records none.
    expect(shellInspectorModeSet(kept, "hidden").inspectorKeptBeside).toBeNull();
    expect(shellInspectorModeSet(chat, "shown").inspectorKeptBeside).toBeNull();
    // A swapped companion does not inherit it, a closed one clears it.
    const browser = shellBrowserSet(kept, true);
    expect(shellLayoutInput(browser, 1600).inspectorBesideCompanion).toBe(false);
    expect(shellInspectorKeptBesideSettled(browser).inspectorKeptBeside).toBeNull();
    const closed = shellCanvasClosed(kept, "s1");
    const settled = shellInspectorKeptBesideSettled(closed);
    expect(settled.inspectorKeptBeside).toBeNull();
    expect(shellInspectorKeptBesideSettled(kept)).toBe(kept);
    // Reopening the Canvas retires the inspector again.
    const reopened = shellCanvasOpened(settled, "s1");
    expect(resolveShellLayout(shellLayoutInput(reopened, 1600)).showsRightInspector).toBe(false);
  });

  it("keeps an empty chat inspector closed in auto mode; code always has content", () => {
    const chat = shellSurfaceSelected(INITIAL_APP_SHELL, "chat");
    expect(shellLayoutInput(chat, 1600, false).inspectorHasContent).toBe(false);
    expect(resolveShellLayout(shellLayoutInput(chat, 1600, false)).showsRightInspector).toBe(false);
    expect(resolveShellLayout(shellLayoutInput(chat, 1600, true)).showsRightInspector).toBe(true);
    const code = shellSurfaceSelected(INITIAL_APP_SHELL, "code");
    expect(shellLayoutInput(code, 1600, false).inspectorHasContent).toBe(true);
    const forced = shellInspectorModeSet(chat, "shown");
    expect(resolveShellLayout(shellLayoutInput(forced, 1600, false)).showsRightInspector).toBe(
      true
    );
  });
});
