/** Memory & search › "Imported from other assistants", wired to the runtime and the native picker. */

import type { JSX } from "react";
import { useMemo } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { ImportedAssistantsSettings } from "../features/import/ImportedAssistantsSettings.js";
import { openExternalUrl } from "../infrastructure/tauri/desktop-bridge.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { createImportDeps, createImportManageDeps } from "./import-ports.js";
import { providerActionsFor } from "./provider-ipc-actions.js";

export function ImportedAssistantsSection({
  mode,
  chatStore
}: {
  mode: ThemeMode;
  chatStore: ChatStore;
}): JSX.Element {
  const deps = useMemo(
    () =>
      createImportDeps({
        chatStore,
        providers: providerActionsFor(chatStore),
        openUrl: (url) => {
          void openExternalUrl(url).catch(() => undefined);
        }
      }),
    [chatStore]
  );
  const manage = useMemo(() => createImportManageDeps(chatStore), [chatStore]);
  return <ImportedAssistantsSettings mode={mode} deps={deps} manage={manage} />;
}
