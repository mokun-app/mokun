/**
 * "Share my setup" wiring for `ShareSetupSettings`: the secret check and
 * candidate list go through the generic transport (no paths); the save dialog,
 * picker preview and import go through the native bridge
 * (`setup-share-bridge.ts` → `src-tauri/src/setup_share.rs`). Null without a
 * desktop bridge or connection.
 */

import type { ChatStore } from "../application/chat-store.js";
import type { ShareSetupActions } from "../features/settings/ShareSetupSettings.js";
import { desktopBridgeAvailable } from "../infrastructure/tauri/desktop-bridge.js";
import {
  exportSetupBundleToSaveDialog,
  importSetupBundleFromGrant,
  pickAndPreviewSetupBundle
} from "../infrastructure/tauri/setup-share-bridge.js";
import { outcomeFailureMessage } from "../application/command-outcome.js";
import { uiText } from "../i18n/ui-text.js";

export function shareSetupActions(
  chatStore: ChatStore,
  connectionId: string | null | undefined
): ShareSetupActions | null {
  if (!desktopBridgeAvailable() || !connectionId) return null;
  const call = async (method: string, params?: unknown): Promise<unknown> => {
    const outcome = await chatStore.executeRaw(method, params);
    if (outcome.kind !== "ok") {
      throw new Error(
        outcomeFailureMessage(outcome, uiText("app.errors.methodFailed", { method }))
      );
    }
    return outcome.result;
  };
  return {
    listCandidates: () => call("listSetupExportCandidates"),
    check: (selection, decisions) => call("exportSetupBundle", { selection, decisions }),
    exportToFile: (selection, decisions) =>
      exportSetupBundleToSaveDialog(connectionId, selection, decisions),
    pickAndPreview: () => pickAndPreviewSetupBundle(connectionId),
    importBundle: (grantId, digest, skip, replace) =>
      importSetupBundleFromGrant(connectionId, grantId, digest, skip, replace)
  };
}
