/** The delete-chat sheet's two runtime calls (`listChatFiles`, `promoteChatArtifact`) on the app's store. */

import type { ChatStore } from "../application/chat-store.js";
import { isRecord } from "../domain/is-record.js";
import { chatDeleteFiles } from "../features/sessions/chat-delete-files-model.js";
import type { ChatDeleteFilesPort } from "../features/sessions/ChatDeleteFilesContext.js";
import { uiText } from "../i18n/ui-text.js";

export function chatDeleteFilesPort(store: ChatStore): ChatDeleteFilesPort {
  return {
    list: async (sessionId) => {
      const outcome = await store.executeRaw("listChatFiles", { sessionId });
      return outcome.kind === "ok" ? chatDeleteFiles(outcome.result, sessionId) : null;
    },
    keep: async (sessionId, ref) => {
      const outcome = await store.executeRaw("promoteChatArtifact", { sessionId, path: ref });
      if (outcome.kind !== "ok") return outcome.message;
      const result = outcome.result;
      if (isRecord(result) && result.success === true) return null;
      return isRecord(result) && typeof result.error === "string" && result.error
        ? result.error
        : uiText("library.keepFailed");
    }
  };
}
