/**
 * Dependency providers for the application tree. Holds the long-lived
 * `ChatStore` (backed by the injected transport) in context so views and
 * tests share one instance without a global singleton.
 */

import type { JSX, ReactNode } from "react";
import { createContext, useContext, useEffect, useMemo } from "react";
import { ChatStore } from "../application/chat-store.js";
import { useChatSelector } from "../application/chat-store-hooks.js";
import type { ChatStoreView } from "../application/chat-store-view.js";
import {
  bindSpeechRuntime,
  speechPortFromChatStore
} from "../application/speech/speech-runtime.js";
import { designImportStatus } from "../domain/design-import-progress.js";
import { ChatDeleteFilesProvider } from "../features/sessions/ChatDeleteFilesContext.js";
import { chatDeleteFilesPort } from "./chat-delete-files-port.js";
import { DesignImportStatusProvider } from "../features/design/design-import-status.js";
import type { TransportAdapter } from "../infrastructure/runtime/runtime-client.js";

const ChatStoreContext = createContext<ChatStore | null>(null);

export function AppProviders({
  transport,
  children
}: {
  transport: TransportAdapter;
  children: ReactNode;
}): JSX.Element {
  const store = useMemo(() => new ChatStore(transport), [transport]);
  const deleteFiles = useMemo(() => chatDeleteFilesPort(store), [store]);
  // Read-aloud and talk mode reach the runtime through this one port (`application/speech`).
  useEffect(() => bindSpeechRuntime(speechPortFromChatStore(store)), [store]);
  return (
    <ChatStoreContext.Provider value={store}>
      <ChatDeleteFilesProvider value={deleteFiles}>
        <ImportStatusFromStore store={store}>{children}</ImportStatusFromStore>
      </ChatDeleteFilesProvider>
    </ChatStoreContext.Provider>
  );
}

const selectImportStatus = (view: ChatStoreView): string | undefined =>
  designImportStatus(view.stream.scalars.designSystemImportProgress);

/** Hands the import buttons the runtime's phase line (`designSystemImportProgress`). */
function ImportStatusFromStore({
  store,
  children
}: {
  store: ChatStore;
  children: ReactNode;
}): JSX.Element {
  const status = useChatSelector(store, selectImportStatus);
  return <DesignImportStatusProvider status={status}>{children}</DesignImportStatusProvider>;
}

export function useChatStore(): ChatStore {
  const store = useContext(ChatStoreContext);
  if (!store) throw new Error("useChatStore requires AppProviders");
  return store;
}
