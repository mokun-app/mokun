/**
 * Runtime actions the board editor host needs, as one stable facade over the
 * chat store and the existing desktop bridge (no new native commands).
 */

import { useMemo } from "react";
import type { ChatStore } from "../application/chat-store.js";
import type { WhiteboardHostDeps } from "../features/chat/whiteboard/tauri-whiteboard-host.js";
import { openExternalUrl, openManagedPath } from "../infrastructure/tauri/desktop-bridge.js";

export function useWhiteboardDeps(chatStore: ChatStore): WhiteboardHostDeps {
  return useMemo(
    () => ({
      execute: (method, params) => chatStore.executeRaw(method, params),
      sendMessage: async (text) => {
        const sent = await chatStore.sendMessage(text);
        return { ok: sent.ok, queued: sent.queued };
      },
      reveal: (path) => openManagedPath(path, true),
      openExternal: (url) => openExternalUrl(url)
    }),
    [chatStore]
  );
}
