/**
 * Chat working-folder picker flow (composer "+" → Work in folder…, and the
 * folder chip): native directory picker → grant-scoped runtime assignment.
 * The display path is optimistic until the next state patch lands.
 */

import type { ChatStore } from "../application/chat-store.js";
import {
  pickDirectory,
  setWorkingFolderFromGrant
} from "../infrastructure/tauri/desktop-bridge.js";
import { uiText } from "../i18n/ui-text.js";
import type { ConfirmFolderIndex } from "./use-folder-index-confirm.js";

export async function pickChatWorkingFolder(
  chatStore: ChatStore,
  connectionId: string | null,
  setDisplayPath: (path: string) => void,
  confirmFolderIndex?: ConfirmFolderIndex
): Promise<boolean> {
  if (!connectionId) return false;
  // The chat on screen when the user asked, even if focus moves meanwhile.
  const sessionId = chatStore.sessionScopeFor("setChatWorkingFolder");
  const picked = await pickDirectory({
    title: uiText("app.pickers.workingFolder"),
    purpose: "workingFolder"
  }).catch(() => null);
  if (!picked?.grantId) return false;
  // The folder is indexed from here on: say what that costs before it is set.
  if (
    confirmFolderIndex &&
    !(await confirmFolderIndex({
      grantId: picked.grantId,
      purpose: "workingFolder",
      name: picked.name
    }))
  ) {
    return false;
  }
  const ok = await setWorkingFolderFromGrant(connectionId, picked.grantId, sessionId).catch(
    () => false
  );
  const shown = picked.displayPath ?? picked.name;
  if (ok && shown) setDisplayPath(shown);
  return ok;
}
