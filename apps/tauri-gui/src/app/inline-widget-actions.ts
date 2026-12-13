/**
 * Inline widget answers for the chat pane (`features/chat/InlineWidget.tsx`):
 * `chooseInlineWidgetReply` on the displayed chat (envelope = `executeRaw`'s
 * focused session). The runtime words and sends the reply; the client names
 * only the message and the target.
 */
import type { ChatStore } from "../application/chat-store.js";
import { isRecord } from "../domain/is-record.js";
import type { InlineWidgetActions } from "../features/chat/InlineWidgetReplies.js";
import { uiText } from "../i18n/ui-text.js";

export function createInlineWidgetActions(
  chatStore: Pick<ChatStore, "executeRaw">
): InlineWidgetActions {
  return {
    choose: async (messageId, target) => {
      const outcome = await chatStore.executeRaw("chooseInlineWidgetReply", {
        messageId,
        ...target
      });
      if (outcome.kind !== "ok") return outcome.message;
      const result = outcome.result;
      if (isRecord(result) && result.success === true) return null;
      return isRecord(result) && typeof result.reason === "string"
        ? result.reason
        : uiText("app.errors.replyNotSent");
    }
  };
}
