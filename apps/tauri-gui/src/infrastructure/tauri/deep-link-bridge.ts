/**
 * Links from outside the app — `mokun://…` URLs the native shell forwards
 * (`src-tauri/src/deep_link.rs`): the ones that arrived before the webview
 * listened are drained once, later ones come as the `deep-link-url` event. The
 * shell only passes the text on; parsing and the decision are the renderer's.
 */

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isTauriRuntime } from "./tauri-transport.js";

export interface DeepLinkBridge {
  /** Calls `handler` for every link, the waiting ones first; resolves to the unsubscribe. */
  subscribe(handler: (url: string) => void): Promise<() => void>;
}

export function deepLinkBridgeAvailable(): boolean {
  return isTauriRuntime();
}

export function createDeepLinkBridge(): DeepLinkBridge {
  return {
    async subscribe(handler) {
      const drain = async (): Promise<void> => {
        const waiting = await invoke<unknown>("take_pending_deep_links");
        if (Array.isArray(waiting)) {
          for (const url of waiting) if (typeof url === "string") handler(url);
        }
      };
      // Listen first: a link between the two calls waits in the shell and is drained.
      const unlisten = await listen<string>("deep-link-url", (event) => {
        if (typeof event.payload === "string") handler(event.payload);
      });
      // A navigation that is not a reload keeps this listener but makes the shell queue links
      // again; the shell says so when the page finished loading.
      const unlistenRearm = await listen("deep-link-rearm", () => {
        void drain().catch((error: unknown) => console.warn("[deep-link] cannot drain", error));
      });
      await drain();
      return () => {
        unlisten();
        unlistenRearm();
      };
    }
  };
}
