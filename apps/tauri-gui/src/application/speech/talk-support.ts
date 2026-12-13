/** Pure helpers of the talk controller: what a refusal, a status and the runtime's phase mean for the UI. */

import type { SpeechRefusalCode, SpeechStatus } from "../../domain/speech.js";
import type { TalkState } from "../../domain/talk-state.js";
import type { TalkBeingPhase } from "../../domain/talk-being.js";
import type { TalkAvailability, TalkFailure, TalkModeState } from "./talk-types.js";

/** How a refused `talkStart` reads to the user; `terms_required` is handled before this. */
export function failureOfRefusal(code: SpeechRefusalCode, message: string): TalkFailure {
  switch (code) {
    case "unavailable":
      return { kind: "speech-unavailable" };
    case "too_many_streams":
      return { kind: "too-many-streams" };
    default:
      return { kind: "start-failed", message };
  }
}

/** Whether the "Speak" button can start a session, from what the runtime and the webview offer. */
export function availabilityOf(input: {
  shellAvailable: boolean;
  connected: boolean;
  status: SpeechStatus | null;
  captureSupported: boolean;
}): TalkAvailability {
  if (!input.shellAvailable) return { kind: "unavailable", reason: "no-native-shell" };
  if (!input.connected) return { kind: "unavailable", reason: "no-connection" };
  if (input.status === null) return { kind: "unavailable", reason: "status-failed" };
  if (!input.status.canSpeak) return { kind: "unavailable", reason: "no-voices" };
  if (!input.status.recognitionAvailable) return { kind: "unavailable", reason: "no-recognition" };
  if (!input.captureSupported) return { kind: "unavailable", reason: "no-capture" };
  return { kind: "available" };
}

/**
 * The being's phase: the runtime's while a session runs, `idle` before and after. A runtime
 * state of another stream (a stale or foreign session) is not this session's.
 */
export function talkBeingPhase(
  session: Pick<TalkModeState, "stage" | "streamId">,
  runtime: TalkState | null
): TalkBeingPhase {
  if (session.stage !== "running") return "idle";
  if (runtime === null || runtime.streamId !== session.streamId) return "listening";
  return runtime.phase;
}
