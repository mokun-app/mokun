/** The public vocabulary of dictation's controller (`dictation-controller.ts`): states, failures, availability. */

import type { MicrophoneFailure } from "./mic-capture.js";

export type DictationStage =
  | "idle"
  /** Terms and the microphone are coming up. */
  | "starting"
  | "recording"
  /** The recording is with the runtime. */
  | "transcribing";

/** Why the last dictation produced no text; kept (for the composer's note) until dismissed or the next start. */
export type DictationFailure =
  | { kind: "microphone"; reason: MicrophoneFailure }
  /** The runtime cannot transcribe (whisper is not installed). */
  | { kind: "unavailable" }
  | { kind: "no-chat" }
  /** The recording held no speech, or was too short to hold any. */
  | { kind: "no-speech" }
  | { kind: "failed"; message: string };

/** Whether the dictation button can start, and why not. */
export type DictationAvailability =
  | { kind: "unknown" }
  | { kind: "available" }
  | {
      kind: "unavailable";
      reason:
        | "no-native-shell"
        | "no-connection"
        | "status-failed"
        | "no-recognition"
        | "no-capture";
    };

export interface DictationState {
  stage: DictationStage;
  failure: DictationFailure | null;
  availability: DictationAvailability;
  /** Clock reading (`deps.now()`) when the recording began; null outside one. */
  startedAt: number | null;
}
