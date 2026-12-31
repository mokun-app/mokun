/** ArrowUp / ArrowDown over the chat's own sent messages (`domain/message-recall.ts`). */

import { useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from "react";
import { recallHistory, recallStep, type Recall } from "../../domain/message-recall.js";
import { readCachedChatMessage, type ChatMessage } from "../../domain/presentation.js";
import { loadFullMessageText, type MessageBodyFetcher } from "./full-message-text.js";

export interface RecallSource {
  /** The open chat's transcript. */
  messages: readonly unknown[];
  fetchBody?: MessageBodyFetcher | undefined;
}

function sentByUser(messages: readonly unknown[]): ChatMessage[] {
  return messages.flatMap((wire) => {
    const message = readCachedChatMessage(wire);
    return message?.role === "user" &&
      message.audience === "user" &&
      !message.fromSession &&
      !message.pullRequestNews
      ? [message]
      : [];
  });
}

interface RecallInput {
  source: RecallSource | undefined;
  sessionId: string | null;
  draft: string;
  setDraft: (text: string) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
}

/** True when the key was taken. */
export function useMessageRecall(
  input: RecallInput
): (event: KeyboardEvent<HTMLTextAreaElement>) => boolean {
  const { source, sessionId, draft, setDraft, inputRef } = input;
  const recalled = useRef<(Recall & { sessionId: string | null }) | null>(null);
  const caretToEnd = useRef(false);
  // What is in the field now, for a body that arrives later.
  const latest = useRef({ draft, sessionId });
  latest.current = { draft, sessionId };

  useLayoutEffect(() => {
    if (!caretToEnd.current) return;
    caretToEnd.current = false;
    const end = inputRef.current?.value.length ?? 0;
    inputRef.current?.setSelectionRange(end, end);
  }, [draft, inputRef]);

  const put = (index: number, text: string): void => {
    recalled.current = { index, text, sessionId };
    caretToEnd.current = true;
    setDraft(text);
  };

  return (event) => {
    const { key, shiftKey, altKey, ctrlKey, metaKey } = event;
    if (key !== "ArrowUp" && key !== "ArrowDown") return false;
    if (!source || shiftKey || altKey || ctrlKey || metaKey) return false;
    const history = recallHistory(sentByUser(source.messages));
    const state = recalled.current?.sessionId === sessionId ? recalled.current : null;
    const next = recallStep(history.length, state, draft, key === "ArrowUp" ? "older" : "newer");
    if (next === null) return false;
    event.preventDefault();
    const message = next === "empty" ? undefined : history[next];
    if (!message || next === "empty") {
      recalled.current = null;
      setDraft("");
    } else if (message.textDeferred !== true) {
      put(next, message.text);
    } else {
      // A cut message comes back whole, never as its preview.
      void loadFullMessageText(message, source.fetchBody).then((text) => {
        const now = latest.current;
        if (text !== null && now.draft === draft && now.sessionId === sessionId) put(next, text);
      });
    }
    return true;
  };
}
