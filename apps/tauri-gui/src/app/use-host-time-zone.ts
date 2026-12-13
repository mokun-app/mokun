/**
 * Keeps the shell's idea of the client's time zone current. The zone goes to
 * Rust with the connection (`tauri-transport.ts`); a person who travels or
 * changes the system zone while Mokun runs is noticed when the window is
 * focused or shown again, the shell is told, and one `getAgentsStatus` makes
 * the runtime compute with the new zone (next runs, due slots) at once.
 */

import { useEffect, useMemo, useRef } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { createAgentsApi } from "../application/agents-api.js";
import { desktopBridgeAvailable } from "../infrastructure/tauri/desktop-bridge.js";
import { readHostTimeZone, setHostTimeZone } from "../infrastructure/tauri/host-time-zone.js";

/** The zone to report after a re-read: `now` when it differs from what the shell has, else null. */
export function changedTimeZone(
  reported: string | undefined,
  now: string | undefined
): string | null {
  return now !== undefined && now !== reported ? now : null;
}

export function useHostTimeZone(input: { chatStore: ChatStore; ready: boolean }): void {
  const { chatStore, ready } = input;
  const api = useMemo(
    () =>
      createAgentsApi((method, params, options) => chatStore.executeRaw(method, params, options)),
    [chatStore]
  );
  // What the shell was told: the zone the connection was opened with.
  const reported = useRef<string | undefined>(undefined);
  reported.current ??= readHostTimeZone();

  useEffect(() => {
    if (!ready || !desktopBridgeAvailable()) return undefined;
    const reread = (): void => {
      if (document.visibilityState === "hidden") return;
      const zone = changedTimeZone(reported.current, readHostTimeZone());
      if (zone === null) return;
      reported.current = zone;
      void setHostTimeZone(zone).then(
        (kept) => (kept ? api.status() : undefined),
        () => {
          // Not delivered: the next focus tries again.
          reported.current = undefined;
        }
      );
    };
    reread();
    window.addEventListener("focus", reread);
    document.addEventListener("visibilitychange", reread);
    return () => {
      window.removeEventListener("focus", reread);
      document.removeEventListener("visibilitychange", reread);
    };
  }, [api, ready]);
}
