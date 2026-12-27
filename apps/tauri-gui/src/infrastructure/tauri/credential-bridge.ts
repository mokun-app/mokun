/**
 * OS credential bridge. Secrets are read/written only through native
 * commands; the webview never persists them (no localStorage, no settings
 * snapshots containing secrets). Browser environments report unavailable.
 */

import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "./tauri-transport.js";

export interface CredentialStatus {
  key: string;
  present: boolean;
  persistent: boolean;
  /** Where values are kept; absent from a shell that only reports `persistent`. */
  store?: "os" | "file" | "memory";
}

export interface CredentialBridge {
  status(keys: string[]): Promise<CredentialStatus[]>;
  set(key: string, value: string): Promise<void>;
  clear(key: string): Promise<void>;
}

export function credentialsAvailable(): boolean {
  return isTauriRuntime();
}

export function createCredentialBridge(): CredentialBridge {
  return {
    status: (keys) => invoke<CredentialStatus[]>("credential_status", { keys }),
    set: async (key, value) => {
      await invoke("set_credential", { key, value });
    },
    clear: async (key) => {
      await invoke("clear_credential", { key });
    }
  };
}
