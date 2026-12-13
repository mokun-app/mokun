/**
 * Hooks of the talk plane for the talk screen, the dock, the composer's "Speak" button and the
 * consent dialog. Everything the runtime decides (the being's phase, the live words, the
 * status line) is `runtime`; everything the client does with audio is `state`.
 *
 *     const talk = useTalkMode();
 *     talk.phase                 // TalkBeingPhase for <TalkBeing phase=…>
 *     talk.runtime?.lastUserText // the user's words as the runtime heard them
 *     talk.runtime?.status       // what the run does while it is silent (tool step)
 *     talk.state.caption         // heardEnd / chunkBoundaries / messageId: spoken vs upcoming text
 *     talk.state.failure         // typed reason the last session did not start or ended
 *     talk.levels()              // { input, output, being } 0..1; read per animation frame
 *     await talk.start();        // click → Sprechen; asks for the terms through useSpeechConsent
 *     talk.interrupt();          // tap / Escape: stop the answer
 *     await talk.submitText(t);  // type instead; { ok, queued }
 *     talk.stop();               // Beenden
 *
 * The session is bound to the chat it started in and ends when another chat is shown. The
 * talk screen should also call `useEndTalkOnUnmount()` so closing the view ends the session.
 */

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import type { TalkBeingPhase } from "../../domain/talk-being.js";
import type { TalkState } from "../../domain/talk-state.js";
import {
  acceptSpeechTerms,
  declineSpeechTerms,
  getSpeechConsentRequest,
  subscribeSpeechConsent,
  type SpeechConsentRequest
} from "./speech-consent.js";
import { currentSpeechRuntime, subscribeSpeechBinding } from "./speech-runtime.js";
import { talkController } from "./speech-defaults.js";
import { talkBeingPhase } from "./talk-support.js";
import type { TalkController } from "./talk-controller.js";
import type { TalkModeState, TalkSubmitResult } from "./talk-types.js";

export interface TalkLevels {
  input: number;
  output: number;
  /** What the being draws: the answer's loudness while it plays, else the microphone's. */
  being: number;
}

export interface TalkModeApi {
  state: TalkModeState;
  /** The runtime's `talk` state of the chat on screen (null = off there). */
  runtime: TalkState | null;
  phase: TalkBeingPhase;
  levels(): TalkLevels;
  refreshAvailability(): Promise<void>;
  start(options?: { locale?: string }): Promise<void>;
  stop(): void;
  toggleMute(): void;
  interrupt(): void;
  submitText(text: string): Promise<TalkSubmitResult>;
  dismissFailure(): void;
  selectVoice(voiceId: string | null): Promise<void>;
  selectSpeed(speed: number): Promise<void>;
  setInputDevice(deviceId: string | null): Promise<void>;
}

/** The runtime's talk state of the chat on screen, re-read when the store or the binding changes. */
export function useRuntimeTalkState(): TalkState | null {
  const subscribe = useCallback((onChange: () => void) => {
    let unsubscribe = currentSpeechRuntime()?.subscribe(onChange);
    const unbind = subscribeSpeechBinding(() => {
      unsubscribe?.();
      unsubscribe = currentSpeechRuntime()?.subscribe(onChange);
      onChange();
    });
    return () => {
      unbind();
      unsubscribe?.();
    };
  }, []);
  return useSyncExternalStore(
    subscribe,
    () => currentSpeechRuntime()?.talkState() ?? null,
    () => null
  );
}

export function useTalkController(controller: TalkController = talkController()): TalkModeApi {
  const state = useSyncExternalStore(
    useCallback((onChange: () => void) => controller.subscribe(onChange), [controller]),
    () => controller.getState(),
    () => controller.getState()
  );
  const runtime = useRuntimeTalkState();
  const phase = talkBeingPhase(state, runtime);
  return useMemo(
    () => ({
      state,
      runtime,
      phase,
      levels() {
        const { input, output } = controller.levels();
        return { input, output, being: output > 0.02 ? output : input };
      },
      refreshAvailability: () => controller.refreshAvailability(),
      start: (options) => controller.start(options),
      stop: () => controller.stop(),
      toggleMute: () => controller.toggleMute(),
      interrupt: () => controller.interrupt(),
      submitText: (text) => controller.submitText(text),
      dismissFailure: () => controller.dismissFailure(),
      selectVoice: (voiceId) => controller.selectVoice(voiceId),
      selectSpeed: (speed) => controller.selectSpeed(speed),
      setInputDevice: (deviceId) => controller.setInputDevice(deviceId)
    }),
    [controller, state, runtime, phase]
  );
}

export function useTalkMode(): TalkModeApi {
  return useTalkController();
}

/** Whether a session is starting or running: the one bit a view that only swaps surfaces needs (it does not re-render per caption). */
export function useTalkActive(controller: TalkController = talkController()): boolean {
  return useSyncExternalStore(
    useCallback((onChange: () => void) => controller.subscribe(onChange), [controller]),
    () => controller.getState().stage !== "off",
    () => false
  );
}

/** Ends the session when the calling view unmounts (the talk screen). */
export function useEndTalkOnUnmount(controller: TalkController = talkController()): void {
  useEffect(() => () => controller.stop(), [controller]);
}

export interface SpeechConsentApi {
  /** The terms to show (runtime-provided title and text), or null when nothing is asked. */
  request: SpeechConsentRequest | null;
  /** "Understood": records the acceptance, then the waiting flow (read-aloud or talk) goes on. */
  accept(): Promise<boolean>;
  /** The dialog closed without accepting. */
  decline(): void;
}

/** The consent dialog's state: open exactly while `request` is non-null. */
export function useSpeechConsent(): SpeechConsentApi {
  const request = useSyncExternalStore(subscribeSpeechConsent, getSpeechConsentRequest, () => null);
  return useMemo(
    () => ({ request, accept: acceptSpeechTerms, decline: declineSpeechTerms }),
    [request]
  );
}
