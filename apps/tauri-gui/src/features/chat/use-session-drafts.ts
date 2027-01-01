import { useEffect, useRef } from "react";
import {
  composerDraftOf,
  keepComposerDraft,
  onDraftHandedBack
} from "../../application/composer-drafts.js";

/**
 * The draft belongs to its chat (`composer-drafts`): it is swapped with the
 * focused chat, and editing a sent message borrows the field, so the draft
 * from before returns when the edit ends. A chat that first gets its id keeps
 * the text typed before it had one.
 */
export function useSessionDrafts(
  sessionId: string | null,
  editingId: string | null,
  draft: string,
  setDraft: (text: string) => void
): void {
  const previous = useRef(sessionId);
  const wasEditing = useRef(false);
  // While a sent message is edited the field is borrowed: the text waits in the store.
  useEffect(
    () =>
      onDraftHandedBack((handedTo, text) => {
        if (handedTo === previous.current && !wasEditing.current) setDraft(text);
      }),
    [setDraft]
  );
  useEffect(() => {
    const from = previous.current;
    previous.current = sessionId;
    if (from !== sessionId && (from !== null || composerDraftOf(sessionId) !== "")) {
      wasEditing.current = false;
      setDraft(composerDraftOf(sessionId));
    } else if (editingId !== null) {
      wasEditing.current = true;
    } else if (wasEditing.current) {
      wasEditing.current = false;
      setDraft(composerDraftOf(sessionId));
    } else {
      keepComposerDraft(sessionId, draft);
    }
  }, [sessionId, editingId, draft]);
}
