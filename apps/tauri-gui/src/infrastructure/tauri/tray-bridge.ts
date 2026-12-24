/**
 * Tray / keep-alive / autostart bridge — thin wrappers over the native
 * `tray_*` and `autostart_*` commands (`src-tauri/src/tray`). The shell owns
 * the OS side (tray icon, close behaviour, login item); the renderer sends the
 * runtime's agent status as a localized payload and receives menu clicks as the
 * `tray-action` event.
 */

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { TrayPayload } from "../../domain/tray-menu.js";
import { isRecord } from "../../domain/is-record.js";
import { isTauriRuntime } from "./tauri-transport.js";

/** `tray`: icon while keep-alive; `minimize`: no tray host, close minimizes; `unsupported`: macOS. */
export type TrayMode = "tray" | "minimize" | "unsupported";

export interface TrayStatus {
  mode: TrayMode;
  flatpak: boolean;
}

export interface TrayBridge {
  update(payload: TrayPayload): Promise<TrayStatus>;
  status(): Promise<TrayStatus>;
  /** Menu clicks the shell does not handle itself; resolves to the unsubscribe. */
  onAction(handler: (id: string) => void): Promise<() => void>;
  autostart(): Promise<boolean>;
  setAutostart(enabled: boolean, reason: string): Promise<boolean>;
  /** The shell asks before quitting while scheduled agents would stop; resolves to the unsubscribe. */
  onQuitRequest(handler: () => void): Promise<() => void>;
  /** The person confirmed: the shell quits. */
  quit(): Promise<void>;
  /** The person kept Mokun running. */
  cancelQuit(): Promise<void>;
}

export function readTrayStatus(value: unknown): TrayStatus {
  const record = isRecord(value) ? value : {};
  const mode = record.mode;
  return {
    mode: mode === "tray" || mode === "minimize" ? mode : "unsupported",
    flatpak: record.flatpak === true
  };
}

export function trayBridgeAvailable(): boolean {
  return isTauriRuntime();
}

export function createTrayBridge(): TrayBridge {
  return {
    update: async (payload) => readTrayStatus(await invoke<unknown>("tray_update", { payload })),
    status: async () => readTrayStatus(await invoke<unknown>("tray_status")),
    onAction: (handler) =>
      listen<string>("tray-action", (event) => {
        if (typeof event.payload === "string") handler(event.payload);
      }),
    onQuitRequest: (handler) => listen("tray-quit-request", () => handler()),
    quit: async () => {
      await invoke<unknown>("tray_quit");
    },
    cancelQuit: async () => {
      await invoke<unknown>("tray_quit_cancel");
    },
    autostart: async () => (await invoke<unknown>("autostart_status")) === true,
    setAutostart: async (enabled, reason) =>
      (await invoke<unknown>("autostart_set", { enabled, reason })) === true
  };
}

/**
 * Unsaved editor edits and the shell's quit / window-close hold: the webview reports whether any
 * buffer is dirty; while it is, the shell asks before leaving (`tray-unsaved-quit-request`), and
 * the answer is `tray_quit` or `tray_quit_cancel`.
 */
export interface UnsavedAsk {
  agentsStop: boolean;
  restart: boolean;
}

export interface UnsavedBridge {
  setUnsaved(unsaved: boolean): Promise<void>;
  /**
   * `agentsStop`: quitting also ends scheduled agents, which the question then names too.
   * `restart`: the question is for "Restart to update".
   */
  onQuitRequest(handler: (ask: UnsavedAsk) => void): Promise<() => void>;
  quit(): Promise<void>;
  cancelQuit(): Promise<void>;
}

export function createUnsavedBridge(): UnsavedBridge {
  return {
    setUnsaved: async (unsaved) => {
      await invoke<unknown>("tray_set_unsaved", { unsaved });
    },
    onQuitRequest: (handler) =>
      listen<Partial<UnsavedAsk> | null>("tray-unsaved-quit-request", (event) =>
        handler({
          agentsStop: event.payload?.agentsStop === true,
          restart: event.payload?.restart === true
        })
      ),
    quit: async () => {
      await invoke<unknown>("tray_quit");
    },
    cancelQuit: async () => {
      await invoke<unknown>("tray_quit_cancel");
    }
  };
}
