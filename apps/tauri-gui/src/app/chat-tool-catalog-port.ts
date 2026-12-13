/** `listChatToolCatalog` as the clients read it: the runtime's groups, validated, or a readable error. */

import type { ChatStore } from "../application/chat-store.js";
import { readChatToolCatalog, type ActiveToolCatalogView } from "../domain/active-tools.js";
import { uiText } from "../i18n/ui-text.js";

export async function loadChatToolCatalog(
  chatStore: ChatStore
): Promise<ActiveToolCatalogView | { error: string }> {
  const outcome = await chatStore.executeRaw("listChatToolCatalog", undefined);
  if (outcome.kind !== "ok") return { error: outcome.message };
  const catalog = readChatToolCatalog(outcome.result);
  return catalog ?? { error: uiText("app.errors.noResponse") };
}
