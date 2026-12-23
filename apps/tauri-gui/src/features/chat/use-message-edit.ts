/**
 * Editing a sent user message happens in the composer (Swift `mokunBeginEditUserMessage`): Edit
 * fills the field with the whole text and shows an "Editing message" chip, Esc or the chip
 * cancels (the composer brings the earlier draft back), and the next send resubmits from that message instead of sending a new one. A refused
 * edit keeps the draft and says why, like any refused send.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { showToast } from "../../application/toast-store.js";
import { uiText } from "../../i18n/ui-text.js";
import type { ComposerEditing, ComposerProps } from "./composer-types.js";
import type { MessageActionHandlers } from "./message-row-chrome.js";

export function useMessageEdit(input: {
  sessionId: string | null;
  actions: MessageActionHandlers | undefined;
  setSeed: (
    update: (prev: { text: string; nonce: number } | null) => { text: string; nonce: number }
  ) => void;
}) {
  const { sessionId, actions, setSeed } = input;
  const [messageId, setMessageId] = useState<string | null>(null);
  const generating = useRef(false);
  generating.current = actions?.generating === true;
  // Another chat has its own composer: an edit does not follow the focus.
  useEffect(() => setMessageId(null), [sessionId]);

  const fill = useCallback(
    (text: string): void => setSeed((prev) => ({ text, nonce: (prev?.nonce ?? 0) + 1 })),
    [setSeed]
  );
  const begin = useCallback(
    (id: string, text: string): void => {
      if (generating.current) {
        showToast(uiText("chat.user.stopBeforeEdit"), { isError: true });
        return;
      }
      setMessageId(id);
      fill(text);
    },
    [fill]
  );
  const cancel = useCallback((): void => setMessageId(null), []);

  const wrapActions = useMemo(
    () => (actions ? { ...actions, onBeginEdit: begin } : undefined),
    [actions, begin]
  );

  const wrapSend =
    (onSend: ComposerProps["onSend"]): ComposerProps["onSend"] =>
    async (text, options) => {
      if (messageId === null || !actions) return options ? onSend(text, options) : onSend(text);
      const reason = (await actions.onEdit(messageId, text)) ?? null;
      if (reason) return { ok: false, queued: false, reason };
      setMessageId(null);
      return { ok: true, queued: false };
    };

  return {
    actions: wrapActions,
    wrapSend,
    editing: messageId === null ? null : ({ messageId, onCancel: cancel } satisfies ComposerEditing)
  };
}
