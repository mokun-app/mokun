/** The runtime calls of Settings › Backup › "Folders from the backup". */

import type { ChatStore } from "../application/chat-store.js";
import { readRestoredGrantsReply, type RestoredGrantsReply } from "../domain/restored-grants.js";
import type { RestoredGrantsPort } from "../features/settings/RestoredFolderGrantsSection.js";
import { uiText } from "../i18n/ui-text.js";

async function grantsCall(
  chatStore: ChatStore,
  method: string,
  params: { ids: string[] } | undefined
): Promise<RestoredGrantsReply> {
  const outcome = await chatStore.executeRaw(method, params);
  if (outcome.kind !== "ok") throw new Error(outcome.message);
  // A confirm that left entries behind answers `success: false` with the list: the list counts.
  const reply = readRestoredGrantsReply(outcome.result);
  if (reply) return reply;
  const result = outcome.result as { error?: unknown } | undefined;
  throw new Error(
    typeof result?.error === "string" ? result.error : uiText("app.errors.notConnectedRuntime")
  );
}

export function restoredGrantsPort(
  chatStore: ChatStore,
  afterAllow: () => Promise<void>
): RestoredGrantsPort {
  return {
    list: () => grantsCall(chatStore, "listRestoredFolderGrants", undefined),
    confirm: (ids) => grantsCall(chatStore, "confirmRestoredFolderGrants", { ids }),
    drop: (ids) => grantsCall(chatStore, "dropRestoredFolderGrants", { ids }),
    afterAllow
  };
}
