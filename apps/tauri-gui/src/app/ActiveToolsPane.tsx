/**
 * Settings › Active tools host: binds the pane to the chat store's IPC
 * (`listChatToolCatalog` for the list, the shared settings load/save for the
 * switches). The catalog is the runtime's; this client validates and never re-derives.
 */

import { useCallback, useMemo, type JSX } from "react";
import { ActiveToolsSettings } from "../features/settings/ActiveToolsSettings.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { useChatStore } from "./AppProviders.js";
import { loadChatToolCatalog } from "./chat-tool-catalog-port.js";

export function ActiveToolsPane({
  mode,
  actions
}: {
  mode: ThemeMode;
  actions: {
    load: () => Promise<Record<string, unknown> | null>;
    save: (settings: Record<string, unknown>) => Promise<void>;
  };
}): JSX.Element {
  const chatStore = useChatStore();
  const loadCatalog = useCallback(() => loadChatToolCatalog(chatStore), [chatStore]);
  const bound = useMemo(
    () => ({ loadCatalog, load: actions.load, save: actions.save }),
    [loadCatalog, actions.load, actions.save]
  );
  return <ActiveToolsSettings mode={mode} actions={bound} />;
}
