/**
 * What the start screen hands the shell before any runtime is connected
 * (Swift `DesignTabStore.prepareLaunch` + `ModeSwitchCoordinator.launchChatProject`):
 * the tab the window opens on and, for a project row, the project that tab
 * serves. `initialAppShell` reads it back; `chatProjectToServe`
 * (`design-shell.ts`) turns it into the project the chat runtime serves.
 */

import {
  persistChatProjectLaunch,
  persistDesignProject,
  persistSurface
} from "./app-shell-store.js";
import type { StorageLike } from "./storage.js";
import { defaultStorage } from "./storage.js";

export type WelcomeLaunch =
  | { surface: "code" }
  /** `chatProjectRoot`: the chat project the Chat tab opens on; absent = the runtime's own pick. */
  | { surface: "chat"; chatProjectRoot?: string | undefined }
  /** `designProjectId`: the design to open; absent = the Design start page. */
  | { surface: "design"; designProjectId?: string | undefined };

/** The launches that start the chat runtime (Chat and Design share it). */
export type ChatRuntimeLaunch = Exclude<WelcomeLaunch, { surface: "code" }>;

export function persistWelcomeLaunch(
  launch: WelcomeLaunch,
  storage: StorageLike | null = defaultStorage()
): void {
  persistSurface(launch.surface, storage);
  persistChatProjectLaunch(
    launch.surface === "chat" ? (launch.chatProjectRoot ?? null) : null,
    storage
  );
  // Code leaves the Design tab's remembered project alone (Swift parity).
  if (launch.surface === "design") persistDesignProject(launch.designProjectId ?? null, storage);
}
