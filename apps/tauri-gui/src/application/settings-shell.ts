/**
 * The Settings window's open / land transitions on the shell snapshot (Swift
 * `presentSettings(landing:)` / `presentCustomize(_:)`).
 */

import type { AppShellState } from "./app-shell-store.js";
import {
  firstProjectLanding,
  projectLanding,
  sharedSpaceLanding,
  type SettingsLanding
} from "./settings-destination.js";
import { sectionForPane } from "./project-home.js";
import {
  shellChatDestinationOpened,
  shellCodeHomeOpened,
  shellProjectHomeOpened
} from "./chat-destination.js";
import { settingsSurfaceOf, type CustomizePaneId } from "./shell-modal.js";

/**
 * Open Settings. A landing picks the page; without one the window opens on the
 * page last shown, app category or project pane (first open: the default).
 */
export function shellSettingsPresented(
  state: AppShellState,
  landing?: SettingsLanding
): AppShellState {
  const next = landing ?? state.settingsLanding;
  if (state.modal?.kind === "settings" && state.settingsLanding === next) return state;
  return { ...state, modal: { kind: "settings" }, settingsLanding: next };
}

/** The user picked another page inside the open window. */
export function shellSettingsLanded(state: AppShellState, landing: SettingsLanding): AppShellState {
  return state.settingsLanding === landing ? state : { ...state, settingsLanding: landing };
}

/** The page the Skills or Connectors link of a project pane leads to. */
function appPageOf(pane: "skills" | "mcp"): "skills" | "connectors" {
  return pane === "skills" ? "skills" : "connectors";
}

/** The Skills or Connectors page with Settings closed (the window's links to them). */
export function shellAppPageOpened(
  state: AppShellState,
  page: "skills" | "connectors"
): AppShellState {
  return shellChatDestinationOpened({ ...state, modal: null }, page);
}

/** The Chat tab's open project: a chat project (its home) or the shared space (its Settings pages). */
export interface ActiveChatProject {
  id: string;
  shared: boolean;
}

/**
 * Swift `presentCustomize(_:)`: a project's settings. In the Chat tab they are the project's home on the
 * section its pane moved to (`sectionForPane`); the shared space's skills and connectors are the app's own pages
 * (`shellAppPageOpened`), its memory a Settings page (`sharedSpaceLanding`);
 * in the Code tab the open workspace's home on its section; otherwise Settings on a pane of the open design,
 * or the project group's first pane.
 */
export function shellProjectPresented(
  state: AppShellState,
  pane: CustomizePaneId | null = null,
  active: ActiveChatProject | null = null,
  codeRoot: string | null = null
): AppShellState {
  const surface = settingsSurfaceOf(state);
  if (surface === "chat" && active) {
    if (active.shared) {
      if (pane === "skills" || pane === "mcp") return shellAppPageOpened(state, appPageOf(pane));
      return shellSettingsPresented(state, sharedSpaceLanding(pane ?? "memory") ?? undefined);
    }
    return shellProjectHomeOpened({ ...state, modal: null }, active.id, {
      section: sectionForPane(pane)
    });
  }
  if (surface === "code" && codeRoot) {
    return shellCodeHomeOpened({ ...state, modal: null }, codeRoot, {
      section: sectionForPane(pane, "code")
    });
  }
  const landing = pane ? projectLanding(pane) : firstProjectLanding(surface);
  return shellSettingsPresented(state, landing ?? undefined);
}
