/**
 * What a message action does, once, for every control that offers it (footer
 * buttons and the row's context menu): which handler runs, with which ids,
 * and from which text — a cut message always from its whole body.
 */

import type { MessageActionKind } from "../../application/message-actions.js";
import type { ChatMessage } from "../../domain/presentation.js";
import { loadFullMessageText } from "./full-message-text.js";
import type { MessageActionHandlers } from "./message-row-chrome.js";
import { toggleReadAloud } from "./read-aloud.js";
import type { RowScope } from "./row-scope.js";

export interface MessageActionOptions {
  /** Called once the text reached the clipboard handler. */
  onCopied?: (() => void) | undefined;
}

export function runMessageAction(
  kind: MessageActionKind,
  message: ChatMessage,
  scope: Pick<RowScope, "precedingUser">,
  actions: MessageActionHandlers,
  { onCopied }: MessageActionOptions = {}
): void {
  switch (kind) {
    case "copy": {
      const copy = (text: string): void => {
        // An answer keeps its formatting; a user's words are copied as typed.
        if (message.role === "assistant" && actions.onCopyRich) actions.onCopyRich(text);
        else actions.onCopy(text);
        onCopied?.();
      };
      if (message.textDeferred === true && actions.fetchMessageDetails) {
        void loadFullMessageText(message, actions.fetchMessageDetails).then((text) => {
          if (text !== null) copy(text);
        });
      } else {
        copy(message.text);
      }
      break;
    }
    case "regenerate": {
      const userId = scope.precedingUser?.id;
      if (userId) actions.onRegenerate(userId, message.id);
      break;
    }
    case "edit":
      // A cut message is edited from its whole text, never from the preview.
      void loadFullMessageText(message, actions.fetchMessageDetails).then((text) => {
        if (text === null) return;
        if (actions.onBeginEdit) actions.onBeginEdit(message.id, text);
        else void actions.onEdit(message.id, text);
      });
      break;
    case "rewind":
      if (message.checkpointRunId) actions.onRewind(message.checkpointRunId);
      break;
    case "fork": {
      const userId = message.role === "assistant" ? scope.precedingUser?.id : message.id;
      if (userId) actions.onFork(userId);
      break;
    }
  }
}

/** Starts or stops reading a message; a preview is swapped for the whole body first. */
export function toggleMessageReadAloud(
  messageId: string,
  source: { text: string; resolveText?: (() => Promise<string | null>) | undefined },
  speaking: boolean
): void {
  if (speaking || !source.resolveText) {
    toggleReadAloud(messageId, source.text);
    return;
  }
  void source.resolveText().then((full) => {
    if (full !== null) toggleReadAloud(messageId, full);
  });
}
