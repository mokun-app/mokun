/**
 * Native menu command bridge. The Rust shell (`src-tauri/src/desktop.rs`) owns
 * the application menu and emits clicked ids on `mokun://menu`; this maps them
 * to the same command plane the in-window controls use. Non-Tauri environments
 * no-op so previews/tests stay inert.
 */

import { listen } from "@tauri-apps/api/event";
import { isTauriRuntime } from "./tauri-transport.js";

export type MenuCommand =
  | "new-chat"
  | "new-incognito-chat"
  | "open-folder"
  | "settings"
  | "export-markdown"
  | "export-html"
  | "export-json"
  | "export-pdf"
  | "show-onboarding";

const MENU_EVENT = "mokun://menu";

const COMMANDS: Record<string, MenuCommand> = {
  "new-chat": "new-chat",
  "new-incognito-chat": "new-incognito-chat",
  "open-folder": "open-folder",
  settings: "settings",
  "export-markdown": "export-markdown",
  "export-html": "export-html",
  "export-json": "export-json",
  "export-pdf": "export-pdf",
  "show-onboarding": "show-onboarding"
};

export function readMenuCommand(id: string): MenuCommand | null {
  return COMMANDS[id] ?? null;
}

/** Subscribe to native menu commands; resolves to an unlisten function. */
export async function listenMenuCommands(
  onCommand: (command: MenuCommand) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  return listen<string>(MENU_EVENT, (event) => {
    const command = readMenuCommand(event.payload);
    if (command) onCommand(command);
  });
}
