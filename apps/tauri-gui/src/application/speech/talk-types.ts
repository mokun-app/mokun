/** The public vocabulary of talk mode's controller (`talk-controller.ts`): states, failures, notices. */

import type { SpeechStatus } from "../../domain/speech.js";
import type { MicrophoneFailure } from "./mic-capture.js";
import type { MicrophoneHold } from "./speech-echo-policy.js";
import type { TalkCaption } from "./talk-caption.js";
import type { TalkEndNotice } from "./talk-stream-policy.js";

export type TalkStage =
  /** No session. */
  | "off"
  /** Terms, microphone and the runtime's session are coming up. */
  | "starting"
  | "running";

/**
 * Why the last session did not start or ended; kept (for the composer's note) until
 * `dismissFailure()` or the next start. A session the user ended or declined has none.
 */
export type TalkFailure =
  | { kind: "microphone"; reason: MicrophoneFailure }
  /** The bundled voices are not installed, or the shell cannot carry audio (browser build). */
  | { kind: "speech-unavailable" }
  /** The runtime cannot recognize speech (no recognizer installed). */
  | { kind: "recognition-unavailable" }
  | { kind: "too-many-streams" }
  /** No chat is on screen or the runtime is not connected. */
  | { kind: "no-chat" }
  | { kind: "start-failed"; message: string }
  | { kind: "connection-lost" }
  /** The runtime ended the session on its own (silence, overload, …). */
  | { kind: "ended"; notice: TalkEndNotice };

/** A line the talk screen shows beside the status while a session runs. */
export type TalkNotice =
  /** No echo cancellation: the microphone is closed while the answer is spoken (tap or Escape interrupts). */
  { kind: "half-duplex" } | { kind: "submit-failed"; message: string };

/** Whether the "Speak" button can start a session, and why not. */
export type TalkAvailability =
  | { kind: "unknown" }
  | { kind: "available" }
  | {
      kind: "unavailable";
      reason:
        | "no-native-shell"
        | "no-connection"
        | "status-failed"
        | "no-voices"
        | "no-recognition"
        | "no-capture";
    };

export interface TalkModeState {
  stage: TalkStage;
  muted: boolean;
  failure: TalkFailure | null;
  notice: TalkNotice | null;
  availability: TalkAvailability;
  /** The chat the session runs in (pinned at start; the session ends when another chat is shown). */
  sessionId: string | null;
  streamId: string | null;
  /** The language the recognizer listens in (BCP-47). */
  locale: string;
  /** The engine does not cancel the echo: the microphone is closed while an answer plays. */
  halfDuplex: boolean;
  /** Why the microphone is not uploaded right now (`none` = it is). */
  microphoneHold: MicrophoneHold;
  /** An answer is queued or sounding in the player. */
  playing: boolean;
  caption: TalkCaption;
  /** Voices, speed and terms as the runtime reported them at the last refresh; null before. */
  speech: SpeechStatus | null;
}

export type TalkSubmitResult = { ok: true; queued: boolean } | { ok: false; message: string };
