/** Pure helpers of the dictation controller: limits, what the runtime's answers mean, availability. */

import type { SpeechStatus } from "../../domain/speech.js";
import type { SpeechTransportFailure } from "../../domain/speech-transport.js";
import type { DictationAvailability, DictationFailure } from "./dictation-types.js";

/**
 * The longest recording the runtime takes in one dictation (about 131 s of 16 kHz s16le); the
 * capture ends and transcribes there. @provenance contract — `MAX_DICTATION_BYTES` in `speech/dictation.ts`.
 */
export const DICTATION_MAX_BYTES = 4 * 1024 * 1024;

/**
 * A recording shorter than this (0.3 s of 16 kHz s16le) holds no word: it is answered
 * "no speech" without a round trip.
 * @provenance design
 */
export const DICTATION_MIN_BYTES = 9_600;

export function concatPcm(chunks: readonly Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/** The runtime refused because the model terms are not accepted (its `409 terms_required`). */
export function termsRefused(failure: SpeechTransportFailure): boolean {
  return (
    failure.kind === "status" &&
    failure.status === 409 &&
    failure.message.startsWith("terms_required")
  );
}

/** What a failed `dictate` means for the user; the runtime's own text is English and never shown. */
export function failureOfDictation(failure: SpeechTransportFailure): DictationFailure {
  if (
    failure.kind === "status" &&
    failure.status === 409 &&
    failure.message.startsWith("recognition_unavailable")
  ) {
    return { kind: "unavailable" };
  }
  return { kind: "failed", message: failure.message };
}

/** Whether the dictation button can start, from what the runtime and the webview offer. */
export function dictationAvailabilityOf(input: {
  shellAvailable: boolean;
  connected: boolean;
  status: SpeechStatus | null;
  captureSupported: boolean;
}): DictationAvailability {
  if (!input.shellAvailable) return { kind: "unavailable", reason: "no-native-shell" };
  if (!input.connected) return { kind: "unavailable", reason: "no-connection" };
  if (input.status === null) return { kind: "unavailable", reason: "status-failed" };
  if (!input.status.dictationAvailable) return { kind: "unavailable", reason: "no-recognition" };
  if (!input.captureSupported) return { kind: "unavailable", reason: "no-capture" };
  return { kind: "available" };
}
