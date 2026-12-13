/**
 * What the composer needs of dictation: the button's state and reason (`useDictationComposer`),
 * the text going into the draft at the caret, and why the last dictation gave no text, shown in
 * the dock until dismissed (`useDictationFailure`). Swift: `ChatInputView.toggleDictation` and
 * the dock's `.dictation` notice.
 */

import { useEffect, useRef, type RefObject } from "react";
import { useDictation } from "../../application/speech/use-dictation.js";
import {
  dictationAvailabilityText,
  dictationFailureText
} from "../../application/speech/speech-copy.js";
import type { DictationStage } from "../../application/speech/dictation-types.js";
import { uiText } from "../../i18n/ui-text.js";
import { insertDictation } from "./dictation-insert.js";

export interface DictationComposer {
  stage: DictationStage;
  /** Clock reading when the recording began (`performance.now()` scale); null outside one. */
  startedAt: number | null;
  /** Dictation can start in this chat right now. */
  startable: boolean;
  /** Why the button is disabled; null while it can start or is in use. */
  reason: string | null;
  toggle(): void;
}

export interface DictationField {
  draft: string;
  update(value: string): void;
}

export function useDictationComposer(input: {
  ready: boolean;
  sessionId: string | null;
  field: DictationField;
  inputRef: RefObject<HTMLTextAreaElement | null>;
}): DictationComposer {
  const dictation = useDictation();
  const { ready, sessionId, inputRef } = input;
  const { refreshAvailability, cancel } = dictation;
  // The text arrives after the user kept typing: it goes in where the caret is by then.
  const latest = useRef(input.field);
  latest.current = input.field;
  useEffect(() => {
    if (ready && sessionId !== null) void refreshAvailability();
  }, [ready, sessionId]);
  // The recording belongs to the chat it began in.
  useEffect(() => cancel, [sessionId]);
  const { state } = dictation;
  const busy = state.stage !== "idle";
  const startable = ready && sessionId !== null && state.availability.kind === "available";
  const insert = (text: string): void => {
    const field = latest.current;
    const el = inputRef.current;
    const at = insertDictation(
      field.draft,
      text,
      el?.selectionStart ?? field.draft.length,
      el?.selectionEnd ?? field.draft.length
    );
    field.update(at.value);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at.caret, at.caret);
    });
  };
  return {
    stage: state.stage,
    startedAt: state.startedAt,
    startable,
    reason: startable
      ? null
      : (dictationAvailabilityText(state.availability) ??
        uiText("speech.availability.noConnection")),
    toggle: () => {
      if (startable || busy) void dictation.toggle(insert);
    }
  };
}

/** Why the last dictation gave no text; null while one runs or after it was dismissed. */
export function useDictationFailure(): { message: string; dismiss: () => void } | null {
  const { state, dismissFailure } = useDictation();
  return state.failure !== null
    ? { message: dictationFailureText(state.failure), dismiss: dismissFailure }
    : null;
}
