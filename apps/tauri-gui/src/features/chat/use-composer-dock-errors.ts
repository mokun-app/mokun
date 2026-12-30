/** The notices of the composer's dock: what a send, talk, dictation or git step left to say. */

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  dismissUnconfirmed,
  subscribeUnconfirmed,
  unconfirmedDraft,
  unconfirmedSnapshot
} from "../../application/composer-drafts.js";
import { uiText } from "../../i18n/ui-text.js";
import type { ComposerDockError } from "./ComposerDockNotices.js";
import type { ComposerProps } from "./composer-types.js";
import { useDictationFailure } from "./use-dictation-composer.js";
import { useTalkFailure } from "./use-talk-composer.js";

/**
 * Said while the field holds, unchanged, a returned message the runtime may have already: its
 * text and files as they came back.
 */
export function useMayHaveArrived(props: ComposerProps, draft: string): ComposerDockError | null {
  useSyncExternalStore(subscribeUnconfirmed, unconfirmedSnapshot);
  const sessionId = props.sessionId ?? null;
  const entry = unconfirmedDraft(sessionId);
  if (!entry || entry.dismissed || props.editing || draft !== entry.field) return null;
  const chips = (props.attachments ?? []).flatMap((chip) => (chip.ipcId ? [chip.ipcId] : []));
  if (chips.length !== entry.attachmentIds.length) return null;
  if (!entry.attachmentIds.every((id) => chips.includes(id))) return null;
  return {
    id: "arrived",
    source: { glyph: "question", label: uiText("composer.errorSend") },
    message: uiText("chat.composer.mayHaveArrived"),
    onDismiss: () => dismissUnconfirmed(sessionId)
  };
}

/** The dock's notice errors: the draft's send failure and the host's outcome note. */
export function useDockErrors(
  props: ComposerProps,
  sendError: string | null,
  clearSendError: () => void
): ComposerDockError[] {
  const talkFailure = useTalkFailure();
  const dictationFailure = useDictationFailure();
  const notice = props.notice ?? null;
  const [dismissedNotice, setDismissedNotice] = useState<string | null>(null);
  useEffect(() => {
    if (notice === null) setDismissedNotice(null);
  }, [notice]);
  const errors: ComposerDockError[] = [];
  if (sendError) {
    errors.push({
      id: "send",
      source: { glyph: "arrow-up", label: uiText("composer.errorSend") },
      message: uiText("chat.composer.draftKept", { error: sendError }),
      onDismiss: clearSendError
    });
  }
  if (talkFailure) {
    errors.push({
      id: "talk",
      source: { glyph: "waveform", label: uiText("talk.button.label") },
      message: talkFailure.message,
      onDismiss: talkFailure.dismiss
    });
  }
  if (dictationFailure) {
    errors.push({
      id: "dictation",
      source: { glyph: "microphone", label: uiText("speech.dictation.title") },
      message: dictationFailure.message,
      onDismiss: dictationFailure.dismiss
    });
  }
  if (notice && notice !== dismissedNotice) {
    errors.push({
      id: "notice",
      source: { glyph: "git-branch", label: uiText("composer.errorGit") },
      message: notice,
      onDismiss: () => {
        setDismissedNotice(notice);
        props.onDismissNotice?.();
      }
    });
  }
  return errors;
}
