/**
 * Application shell state: theme, the open dialog, column modes and
 * widths, and the chat companion (Canvas / code editor / browser) beside the chat.
 * Pure transitions; the container holds the snapshot in `useState`. Layout
 * geometry is never decided here — `shellLayoutInput` only feeds the single
 * resolver (`derived/shell-layout.ts`, pinned by `contracts/shell-layout.json`).
 */

import { defaultStorage, readJson, removeKey, writeJson, type StorageLike } from "./storage.js";
import type { MokunSurfaceMode } from "@mokun/runtime/ipc/browser";
import {
  companionWidthColumn,
  DESIGN_PANEL_DEFAULTS,
  designPreviewWidth,
  shellDesignPreviewOpen,
  shellPanelModes
} from "./design-shell.js";
import { designSidebarMode } from "./design-page-panel.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { ShellModal } from "./shell-modal.js";
import type { ProjectHomeSections } from "./project-home.js";
import { DEFAULT_SETTINGS_LANDING, type SettingsLanding } from "./settings-destination.js";
import { shellSupportsInspector, type ChatDestination } from "./chat-destination.js";
import { launchIntentShell, readLaunchIntent } from "./launch-intent.js";
import type {
  ShellCompanion,
  ShellCompanionFocus,
  ShellLayoutInput,
  SidebarMode
} from "./derived/shell-layout.js";

/** Inspector visibility policy. Mirrors Swift `MokunAppState.inspectorMode`. */
export type ShellInspectorMode = "auto" | "shown" | "hidden";

/** Appearance preference. Mirrors Swift `MokunAppearanceMode`. */
export type ThemePreference = "system" | "light" | "dark";

/** Resizable shell columns (sidebar, inspector) and the companion kinds. */
/** Draggable widths; `designPreview` is the browser while it shows a design project (Swift `designPreviewWidth`). */
export type ShellColumn =
  | "sidebar"
  | "inspector"
  | "canvas"
  | "editor"
  | "browser"
  | "designPreview";

/** Resolve a preference to a concrete palette mode. */
export function resolveThemeMode(preference: ThemePreference, prefersDark: boolean): ThemeMode {
  if (preference === "system") return prefersDark ? "dark" : "light";
  return preference;
}

/** Current OS dark-mode preference (false where the API is unavailable). */
export function prefersDarkNow(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

/** One session's canvas pin (Swift `ChatCanvasStore` per-session maps). */
export interface SessionCanvas {
  path: string;
  open: boolean;
  expanded: boolean;
}

export interface AppShellState {
  theme: ThemeMode;
  /** User preference behind `theme` (system/light/dark). */
  themePreference: ThemePreference;
  /**
   * Settings dialog over the still-mounted chat (or page)
   * (Swift `MokunAppState.presentedModal`); null = only the chat shows.
   */
  modal: ShellModal | null;
  /** The Settings page and segment shown (Swift `settingsLanding`); the gear reopens where it was left. */
  settingsLanding: SettingsLanding;
  /** Chat-mode Projects / Library page in the chat pane's place (`chat-destination.ts`); null = the chat. */
  chatDestination: ChatDestination | null;
  /** The section each project home's Knowledge / Settings tab was left on (`project-home.ts`). */
  projectHomeSections: ProjectHomeSections;
  /** The New project dialog over any page (the tree's "+", ⌘K). */
  newProjectOpen: boolean;
  inspectorMode: ShellInspectorMode;
  /** Navigation column policy (Swift `sidebarMode`): auto or user-hidden. */
  sidebarMode: SidebarMode;
  /** Runtime surface: code (project folder) or chat (chat projects). */
  surface: MokunSurfaceMode;
  /**
   * The Design tab (`design-shell.ts`): a client view over the chat runtime —
   * `surface` stays "chat" while it is on. Never a third runtime mode.
   */
  designTab: boolean;
  /** Design project open in the Design tab; null shows the project overview. */
  designProjectId: string | null;
  /**
   * The Chat tab's own project folder (never a design project's), so Design →
   * Chat comes back to it. Null: the runtime keeps or resolves its chat
   * workspace. Session-scoped: only the start screen's one-shot launch key
   * (`persistChatProjectLaunch`) seeds it.
   */
  chatProjectRoot: string | null;
  /** The Design tab's own sidebar / inspector policy (`shellPanelModes`); both start hidden. */
  designPanels: { sidebarMode: SidebarMode; inspectorMode: ShellInspectorMode };
  /**
   * Chat canvas beside the transcript (chat surface companion). The three
   * canvas fields describe `canvasSessionId`'s canvas; other sessions' pins
   * wait in `canvasBySession` (Swift `ChatCanvasStore`: session-scoped,
   * survives a session switch, not a relaunch).
   */
  canvasOpen: boolean;
  /** Artifact ref the canvas shows — independent of the inspector selection. */
  canvasPath: string | null;
  /** Canvas asked to fill the detail (Expand). */
  canvasExpanded: boolean;
  /**
   * The user opened the Canvas page: it takes the keyboard once it is up
   * (Swift `ChatCanvasStore.open(takesFocus:)`). Every Canvas open here is the
   * user's: this client pins no page a turn writes.
   */
  canvasWantsFocus: boolean;
  /** Session the canvas fields belong to. */
  canvasSessionId: string | null;
  /** Parked canvases of the other sessions. */
  canvasBySession: Readonly<Record<string, SessionCanvas>>;
  /** Workspace editor beside the chat (code surface companion). */
  editorOpen: boolean;
  /**
   * Browser pane beside the chat (Chat and Code tabs). While open it takes the
   * companion slot; Canvas / editor keep their state underneath. Only the
   * user opens it (S4) — an agent-driven page only marks the titlebar toggle.
   * Never set in the Design tab: its preview is derived (`shellCompanion`).
   */
  browserOpen: boolean;
  /** Browser asked to fill the detail (full screen, like the Canvas's Expand). */
  browserExpanded: boolean;
  /** Which pane an exclusive (too narrow to split) companion shows. */
  companionFocus: ShellCompanionFocus;
  /**
   * Companion the user last chose the inspector beside (Swift
   * `inspectorKeptBeside`): it does not retire the inspector while it stays
   * open. Session-scoped, never persisted.
   */
  inspectorKeptBeside: ShellCompanion | null;
  /** User-dragged widths; null = the SHELL_METRICS default. */
  widths: Record<ShellColumn, number | null>;
  /**
   * A draft for the next chat composer on screen (Design → Continue in Code);
   * the composer takes it once. Session-scoped, never persisted.
   */
  composerSeed: { text: string; nonce: number } | null;
}

export const INITIAL_APP_SHELL: AppShellState = {
  theme: "light",
  themePreference: "system",
  modal: null,
  settingsLanding: DEFAULT_SETTINGS_LANDING,
  chatDestination: null,
  projectHomeSections: {},
  newProjectOpen: false,
  inspectorMode: "auto",
  sidebarMode: "auto",
  surface: "code",
  designTab: false,
  designProjectId: null,
  chatProjectRoot: null,
  designPanels: DESIGN_PANEL_DEFAULTS,
  canvasOpen: false,
  canvasPath: null,
  canvasExpanded: false,
  canvasWantsFocus: false,
  canvasSessionId: null,
  canvasBySession: {},
  editorOpen: false,
  browserOpen: false,
  browserExpanded: false,
  companionFocus: "companion",
  inspectorKeptBeside: null,
  widths: {
    sidebar: null,
    inspector: null,
    canvas: null,
    editor: null,
    browser: null,
    designPreview: null
  },
  composerSeed: null
};

export function shellThemeSet(
  state: AppShellState,
  preference: ThemePreference,
  prefersDark: boolean
): AppShellState {
  const theme = resolveThemeMode(preference, prefersDark);
  if (state.themePreference === preference && state.theme === theme) return state;
  return { ...state, themePreference: preference, theme };
}

/** Close any dialog and show the chat (Swift `dismissModal`). */
export function shellModalDismissed(state: AppShellState): AppShellState {
  if (state.modal === null) return state;
  return { ...state, modal: null };
}

/**
 * The user's inspector choice. "shown" picked while a companion is open also
 * keeps the column beside that companion (the user has the last word over
 * the companion's retire rule); any other choice drops that.
 */
export function shellInspectorModeSet(
  state: AppShellState,
  inspectorMode: ShellInspectorMode
): AppShellState {
  const companion = shellCompanion(state);
  const inspectorKeptBeside = inspectorMode === "shown" && companion !== "none" ? companion : null;
  if (
    shellPanelModes(state).inspectorMode === inspectorMode &&
    state.inspectorKeptBeside === inspectorKeptBeside
  ) {
    return state;
  }
  return state.designTab
    ? { ...state, designPanels: { ...state.designPanels, inspectorMode }, inspectorKeptBeside }
    : { ...state, inspectorMode, inspectorKeptBeside };
}

/** A companion that closed or changed takes the kept-beside choice with it. */
export function shellInspectorKeptBesideSettled(state: AppShellState): AppShellState {
  if (state.inspectorKeptBeside === null || state.inspectorKeptBeside === shellCompanion(state)) {
    return state;
  }
  return { ...state, inspectorKeptBeside: null };
}

export function shellSidebarModeSet(state: AppShellState, sidebarMode: SidebarMode): AppShellState {
  if (shellPanelModes(state).sidebarMode === sidebarMode) return state;
  return state.designTab
    ? { ...state, designPanels: { ...state.designPanels, sidebarMode } }
    : { ...state, sidebarMode };
}

export function shellSurfaceSelected(
  state: AppShellState,
  surface: MokunSurfaceMode
): AppShellState {
  if (state.surface === surface) return state;
  return { ...state, surface, chatDestination: null };
}

/**
 * Make `sessionId`'s canvas the active one: park the current session's pin,
 * restore the next session's (closed when it never had one). Same reference
 * when the session is already active.
 */
export function shellCanvasSessionSelected(
  state: AppShellState,
  sessionId: string | null
): AppShellState {
  if (state.canvasSessionId === sessionId) return state;
  const parked: Record<string, SessionCanvas> = { ...state.canvasBySession };
  if (state.canvasSessionId !== null) {
    if (state.canvasPath !== null) {
      parked[state.canvasSessionId] = {
        path: state.canvasPath,
        open: state.canvasOpen,
        expanded: state.canvasExpanded
      };
    } else {
      delete parked[state.canvasSessionId];
    }
  }
  const restored = sessionId !== null ? parked[sessionId] : undefined;
  if (sessionId !== null) delete parked[sessionId];
  return {
    ...state,
    canvasSessionId: sessionId,
    canvasBySession: parked,
    canvasOpen: restored?.open ?? false,
    canvasPath: restored?.path ?? null,
    canvasExpanded: restored?.expanded ?? false,
    canvasWantsFocus: false
  };
}

/**
 * Open `sessionId`'s canvas in front; `path` pins what it shows (omitted:
 * keep the session's pin). No session → nothing to pin (Swift guard).
 * The open is the user's, so the page takes the keyboard.
 */
export function shellCanvasOpened(
  state: AppShellState,
  sessionId: string | null,
  path?: string
): AppShellState {
  const scoped = shellCanvasSessionSelected(state, sessionId);
  if (sessionId === null) return scoped;
  const canvasPath = path === undefined ? scoped.canvasPath : path;
  if (
    scoped.canvasOpen &&
    !scoped.browserOpen &&
    scoped.companionFocus === "companion" &&
    scoped.canvasPath === canvasPath
  ) {
    return scoped.canvasWantsFocus ? scoped : { ...scoped, canvasWantsFocus: true };
  }
  return {
    ...scoped,
    canvasOpen: true,
    canvasPath,
    canvasWantsFocus: true,
    companionFocus: "companion",
    // One companion at a time: an opened canvas takes the slot back from the
    // browser (in the Design tab it stands in front of the preview).
    browserOpen: false,
    browserExpanded: false
  };
}

/** Close `sessionId`'s canvas and drop its expansion; the pin stays for reopening. */
export function shellCanvasClosed(state: AppShellState, sessionId: string | null): AppShellState {
  const scoped = shellCanvasSessionSelected(state, sessionId);
  if (!scoped.canvasOpen && !scoped.canvasExpanded) return scoped;
  return { ...scoped, canvasOpen: false, canvasExpanded: false, canvasWantsFocus: false };
}

/** The page took the keyboard (or went away): the wish ends. */
export function shellCanvasFocusTaken(state: AppShellState): AppShellState {
  return state.canvasWantsFocus ? { ...state, canvasWantsFocus: false } : state;
}

export function shellCanvasExpandedSet(
  state: AppShellState,
  sessionId: string | null,
  expanded: boolean
): AppShellState {
  const scoped = shellCanvasSessionSelected(state, sessionId);
  if (scoped.canvasExpanded === expanded || (expanded && !scoped.canvasOpen)) return scoped;
  return { ...scoped, canvasExpanded: expanded };
}

/**
 * Opening a file closes any dialog and brings the editor companion to the
 * front, ahead of the browser and the Canvas (the Canvas keeps its pin).
 */
export function shellEditorSet(state: AppShellState, editorOpen: boolean): AppShellState {
  if (editorOpen) {
    if (
      state.editorOpen &&
      !state.browserOpen &&
      !state.canvasOpen &&
      state.modal === null &&
      state.companionFocus === "companion"
    ) {
      return state;
    }
    return {
      ...state,
      editorOpen: true,
      browserOpen: false,
      browserExpanded: false,
      canvasOpen: false,
      canvasExpanded: false,
      modal: null,
      companionFocus: "companion"
    };
  }
  if (!state.editorOpen) return state;
  return { ...state, editorOpen: false };
}

/**
 * Opening the browser brings it to the front; closing returns the slot to
 * Canvas / editor. The Design tab has no browser: its slot is the preview.
 */
export function shellBrowserSet(state: AppShellState, browserOpen: boolean): AppShellState {
  if (state.designTab) return state;
  if (browserOpen) {
    if (state.browserOpen && state.companionFocus === "companion") return state;
    return { ...state, browserOpen: true, companionFocus: "companion" };
  }
  if (!state.browserOpen) return state;
  return { ...state, browserOpen: false, browserExpanded: false };
}

/** Full screen for the browser slot (browser or design preview); closing it drops it. */
export function shellBrowserExpandedSet(state: AppShellState, expanded: boolean): AppShellState {
  if (state.browserExpanded === expanded || (expanded && shellCompanion(state) !== "browser")) {
    return state;
  }
  return { ...state, browserExpanded: expanded };
}

export function shellCompanionFocusSet(
  state: AppShellState,
  companionFocus: ShellCompanionFocus
): AppShellState {
  if (state.companionFocus === companionFocus) return state;
  return { ...state, companionFocus };
}

export function shellColumnWidthSet(
  state: AppShellState,
  column: ShellColumn,
  width: number | null
): AppShellState {
  const next = width === null ? null : Math.round(width);
  if (state.widths[column] === next) return state;
  return { ...state, widths: { ...state.widths, [column]: next } };
}

/**
 * The side surface beside the chat. The editor belongs to the code surface
 * (Swift `ChatView` editor split); the Canvas serves both — the chat's pages
 * and the code workspace's HTML pages (the one design viewer) — and the
 * browser too. The browser, while open, holds the slot; an open Canvas stands
 * in front of the editor, which keeps its tabs underneath. A dialog floats
 * above and never hides it.
 *
 * The Design tab is derived, not stored: an open project's preview is the
 * floor of the slot (the "browser" companion) and an opened canvas stands in
 * front of it (Swift `ShellCompanion.resolve`).
 */
export function shellCompanion(state: AppShellState): ShellCompanion {
  if (state.designTab) {
    if (state.canvasOpen) return "canvas";
    return shellDesignPreviewOpen(state) ? "browser" : "none";
  }
  if (state.browserOpen) return "browser";
  if (state.canvasOpen) return "canvas";
  if (state.surface === "code" && state.editorOpen) return "editor";
  return "none";
}

/**
 * Resolver input for the current shell snapshot — the only layout feed.
 * `chatOverviewHasContent` (`chat-overview-model.ts`) decides whether the chat inspector has
 * anything to show; the code inspector always has its explorer. A Chat-tab destination page has
 * no chat overview to show: the inspector rests there and keeps the user's choice.
 */
export function shellLayoutInput(
  state: AppShellState,
  windowWidth: number,
  chatOverviewHasContent = true,
  /** A chat is on screen; Code's start page (a new chat with no session) has no inspector. */
  chatOpen = true
): ShellLayoutInput {
  const companion = shellCompanion(state);
  const companionWidth =
    companion === "none"
      ? null
      : (state.widths[companionWidthColumn(state, companion)] ??
        designPreviewWidth(state, companion));
  const panels = shellPanelModes(state);
  return {
    windowWidth,
    inspectorMode: panels.inspectorMode,
    surface: state.surface,
    // Fill mode takes the design tree with it; the Design tab has the page panel in place of the inspector.
    sidebarMode: designSidebarMode(
      panels.sidebarMode,
      shellDesignPreviewOpen(state) && state.browserExpanded
    ),
    supportsInspector: shellSupportsInspector(state, chatOpen),
    inspectorHasContent: state.surface === "code" || chatOverviewHasContent,
    detailMinimumWidth: 420,
    ...(state.widths.sidebar !== null ? { sidebarWidth: state.widths.sidebar } : {}),
    ...(state.widths.inspector !== null ? { inspectorWidth: state.widths.inspector } : {}),
    companion,
    ...(companionWidth !== null ? { companionWidth } : {}),
    companionExpanded:
      (companion === "canvas" && state.canvasExpanded) ||
      (companion === "browser" && state.browserExpanded),
    companionFocus: state.companionFocus,
    inspectorBesideCompanion: companion !== "none" && state.inspectorKeptBeside === companion,
    sidebarOutranksCompanion: state.designTab
  };
}

const THEME_KEY = "mokun.theme";
const INSPECTOR_KEY = "mokun.inspectorMode";
const SIDEBAR_KEY = "mokun.sidebarMode";
const SURFACE_KEY = "mokun.surface";
/** The open design project survives a relaunch (Swift `DesignTabStore.openProjectDefaultsKey`). */
const DESIGN_PROJECT_KEY = "mokun.designProject";
/**
 * The chat project a start-screen row opens the Chat tab on (its folder). A
 * one-shot hand-off: `initialAppShell` seeds `chatProjectRoot` from it and the
 * shell clears it once mounted, so a relaunch never returns to a stale pick.
 */
const CHAT_PROJECT_LAUNCH_KEY = "mokun.chatProjectLaunch";

/** Swift-parity storage keys for the user-dragged widths. */
export const SHELL_WIDTH_KEYS: Readonly<Record<ShellColumn, string>> = {
  sidebar: "mokun.sidebarWidth",
  inspector: "mokun.inspectorWidth",
  canvas: "mokun.canvasSplitWidth",
  editor: "mokun.editorSplitWidth",
  browser: "mokun.browserSplitWidth",
  designPreview: "mokun.designPreviewWidth"
};

/** Persisted appearance preference; unknown/malformed values fall back to system. */
export function readPersistedTheme(
  storage: StorageLike | null = defaultStorage()
): ThemePreference {
  const value = readJson<unknown>(storage, THEME_KEY);
  return value === "dark" || value === "light" ? value : "system";
}

export function persistTheme(
  preference: ThemePreference,
  storage: StorageLike | null = defaultStorage()
): void {
  writeJson(storage, THEME_KEY, preference);
}

/** Persisted inspector policy; unknown/malformed values fall back to auto. */
export function readPersistedInspectorMode(
  storage: StorageLike | null = defaultStorage()
): ShellInspectorMode {
  const value = readJson<unknown>(storage, INSPECTOR_KEY);
  return value === "shown" || value === "hidden" ? value : "auto";
}

export function persistInspectorMode(
  inspectorMode: ShellInspectorMode,
  storage: StorageLike | null = defaultStorage()
): void {
  writeJson(storage, INSPECTOR_KEY, inspectorMode);
}

/** Persisted navigation policy; unknown/malformed values fall back to auto. */
export function readPersistedSidebarMode(
  storage: StorageLike | null = defaultStorage()
): SidebarMode {
  return readJson<unknown>(storage, SIDEBAR_KEY) === "hidden" ? "hidden" : "auto";
}

export function persistSidebarMode(
  sidebarMode: SidebarMode,
  storage: StorageLike | null = defaultStorage()
): void {
  writeJson(storage, SIDEBAR_KEY, sidebarMode);
}

/** Persisted runtime surface; unknown/malformed values fall back to code. The Design tab runs on chat. */
export function readPersistedSurface(
  storage: StorageLike | null = defaultStorage()
): MokunSurfaceMode {
  const value = readJson<unknown>(storage, SURFACE_KEY);
  return value === "chat" || value === "design" ? "chat" : "code";
}

/** Whether the persisted client surface is the Design tab. */
export function readPersistedDesignTab(storage: StorageLike | null = defaultStorage()): boolean {
  return readJson<unknown>(storage, SURFACE_KEY) === "design";
}

export function readPersistedDesignProject(
  storage: StorageLike | null = defaultStorage()
): string | null {
  const value = readJson<unknown>(storage, DESIGN_PROJECT_KEY);
  return typeof value === "string" && value ? value : null;
}

export function persistDesignProject(
  projectId: string | null,
  storage: StorageLike | null = defaultStorage()
): void {
  if (projectId) writeJson(storage, DESIGN_PROJECT_KEY, projectId);
  else removeKey(storage, DESIGN_PROJECT_KEY);
}

export function readPersistedChatProjectLaunch(
  storage: StorageLike | null = defaultStorage()
): string | null {
  const value = readJson<unknown>(storage, CHAT_PROJECT_LAUNCH_KEY);
  return typeof value === "string" && value ? value : null;
}

export function persistChatProjectLaunch(
  projectRoot: string | null,
  storage: StorageLike | null = defaultStorage()
): void {
  if (projectRoot) writeJson(storage, CHAT_PROJECT_LAUNCH_KEY, projectRoot);
  else removeKey(storage, CHAT_PROJECT_LAUNCH_KEY);
}

export function persistSurface(
  surface: MokunSurfaceMode | "design",
  storage: StorageLike | null = defaultStorage()
): void {
  writeJson(storage, SURFACE_KEY, surface);
}

/** Persisted widths; anything but a positive finite number means "default". */
export function readPersistedWidths(
  storage: StorageLike | null = defaultStorage()
): Record<ShellColumn, number | null> {
  const read = (column: ShellColumn): number | null => {
    const value = readJson<unknown>(storage, SHELL_WIDTH_KEYS[column]);
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
  };
  return {
    sidebar: read("sidebar"),
    inspector: read("inspector"),
    canvas: read("canvas"),
    editor: read("editor"),
    browser: read("browser"),
    designPreview: read("designPreview")
  };
}

/** Written on drag end only; null (double-click reset) forgets the width. */
export function persistShellWidth(
  column: ShellColumn,
  width: number | null,
  storage: StorageLike | null = defaultStorage()
): void {
  if (width === null) removeKey(storage, SHELL_WIDTH_KEYS[column]);
  else writeJson(storage, SHELL_WIDTH_KEYS[column], Math.round(width));
}

/** Shell snapshot seeded from persisted preferences (survive relaunch). */
export function initialAppShell(storage: StorageLike | null = defaultStorage()): AppShellState {
  const themePreference = readPersistedTheme(storage);
  const designTab = readPersistedDesignTab(storage);
  const designProjectId = readPersistedDesignProject(storage);
  const intent = readLaunchIntent(storage);
  const surface = readPersistedSurface(storage);
  return {
    ...INITIAL_APP_SHELL,
    themePreference,
    theme: resolveThemeMode(themePreference, prefersDarkNow()),
    inspectorMode: readPersistedInspectorMode(storage),
    sidebarMode: readPersistedSidebarMode(storage),
    surface,
    designTab,
    designProjectId,
    chatProjectRoot: readPersistedChatProjectLaunch(storage),
    widths: readPersistedWidths(storage),
    ...launchIntentShell(intent, 0)
  };
}
