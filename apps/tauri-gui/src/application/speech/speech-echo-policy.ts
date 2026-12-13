/**
 * Whether the microphone may be uploaded now (echo policy of talk mode). The runtime treats
 * speech of 0.5 s or more while its phase is `speaking` as the user taking the floor, so the
 * microphone must carry no echo of the answer then. Where the engine really cancels the echo
 * (WebView2 / Chromium run an echo canceller whose reference is the app's own output) the
 * microphone is open all the time and the user can interrupt by speaking: full duplex. Where
 * it does not (WebKitGTK reports no cancellation), the microphone is closed while the answer
 * is spoken and for a short tail after it: half duplex, and the user interrupts with a tap or
 * Escape. The Mac does the same decision (`TalkTurnPolicy.inputClosedUntil`).
 */

import type { TalkPhase } from "../../domain/talk-state.js";

/**
 * How long after playback ends the room still carries the answer (speaker decay plus output
 * latency). @provenance design — the Mac's tail, `TalkTurnPolicy.echoTail`.
 */
export const ECHO_TAIL_MS = 400;

/** Why the microphone is not uploaded; `none` = it is. */
export type MicrophoneHold = "none" | "muted" | "echo";

export interface MicrophoneFacts {
  /** The user muted the microphone. */
  muted: boolean;
  /** `echoCancelling(track.getSettings())`: the engine cancels the echo of the app's output. */
  echoCancelling: boolean;
  /** The runtime's phase for this chat (`talk.phase`), null before its first state. */
  phase: TalkPhase | null;
  /** The player is playing an answer right now. */
  playing: boolean;
  /** Milliseconds since playback last ended; `Infinity` = it never played. */
  sincePlaybackEnded: number;
}

/** Whether the engine cancels the echo, from what the capture track reports (`getSettings()`). */
export function echoCancelling(settings: { echoCancellation?: unknown }): boolean {
  return settings.echoCancellation === true;
}

export function microphoneHold(facts: MicrophoneFacts): MicrophoneHold {
  if (facts.muted) return "muted";
  if (facts.echoCancelling) return "none";
  const answering = facts.phase === "speaking" || facts.playing;
  return answering || facts.sincePlaybackEnded < ECHO_TAIL_MS ? "echo" : "none";
}
