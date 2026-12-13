/**
 * What the composer needs of talk mode: whether the "Speak" button is there and starting a
 * session (`useTalkComposer`), and why the last session did not start or ended, shown in the
 * dock until dismissed (`useTalkFailure`). Swift: `ChatInputView.talkAvailability / startTalk`
 * and the dock's `.talk` notice.
 */

import { useEffect } from "react";
import { talkAvailabilityText, talkFailureText } from "../../application/speech/speech-copy.js";
import { uiText } from "../../i18n/ui-text.js";
import { dictationController } from "../../application/speech/speech-defaults.js";
import { useTalkMode } from "../../application/speech/use-talk-mode.js";

export interface TalkComposer {
  /** The button is drawn: a chat is open and no session runs. */
  visible: boolean;
  /** Speech can start in this chat right now. */
  startable: boolean;
  /** Why the drawn button is disabled; null while it can start. */
  reason: string | null;
  start(): void;
}

export function useTalkComposer(input: { ready: boolean; sessionId: string | null }): TalkComposer {
  const talk = useTalkMode();
  const { ready, sessionId } = input;
  const { refreshAvailability } = talk;
  useEffect(() => {
    if (ready && sessionId !== null) void refreshAvailability();
  }, [ready, sessionId]);
  const { state } = talk;
  const startable =
    ready && sessionId !== null && state.stage === "off" && state.availability.kind === "available";
  return {
    visible: sessionId !== null && state.stage === "off",
    startable,
    // Until the runtime is connected the availability cannot be read, and a start would only fail.
    reason: startable
      ? null
      : (talkAvailabilityText(state.availability) ?? uiText("speech.availability.noConnection")),
    // One microphone owner at a time: a recording in progress gives way to the session.
    start: () => {
      dictationController().cancel();
      void talk.start();
    }
  };
}

/** Why the last session did not start or ended; null while one runs. */
export function useTalkFailure(): { message: string; dismiss: () => void } | null {
  const { state, dismissFailure } = useTalkMode();
  return state.stage === "off" && state.failure !== null
    ? { message: talkFailureText(state.failure), dismiss: dismissFailure }
    : null;
}
