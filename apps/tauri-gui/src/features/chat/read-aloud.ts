/**
 * Read-aloud for assistant footers and menus (Swift `VoiceService.toggleReadAloud`), on every
 * platform: the runtime synthesizes the message (`speechSynthesize`) and the audio plays on
 * the shared audio context (`application/speech/read-aloud-controller.ts`). One message at a
 * time — toggling the same message stops; another replaces it; a chat change stops it. The
 * runtime decides whether voices exist (`speechStatus`); a failure or a missing consent
 * surfaces through `getReadAloudFailure` and `useSpeechConsent`.
 */

import { readAloudController } from "../../application/speech/speech-defaults.js";
import type { ReadAloudFailure } from "../../application/speech/read-aloud-controller.js";

export type { ReadAloudFailure } from "../../application/speech/read-aloud-controller.js";

export function getSpeakingMessageId(): string | null {
  return readAloudController().speakingMessageId();
}

/** Notified when the message being read changes or a failure appears or is dismissed. */
export function subscribeSpeakingMessageId(listener: () => void): () => void {
  return readAloudController().subscribe(listener);
}

export function stopReadAloud(): void {
  readAloudController().stop();
}

/**
 * Toggle read-aloud for a message. Returns whether speech is now active for that message
 * (false when stopped, empty, or speech is not available here).
 */
export function toggleReadAloud(messageId: string, text: string): boolean {
  return readAloudController().toggle(messageId, text);
}

/** Why the last read-aloud did not play, until dismissed or the next one starts. */
export function getReadAloudFailure(): ReadAloudFailure | null {
  return readAloudController().currentFailure();
}

export function dismissReadAloudFailure(): void {
  readAloudController().dismissFailure();
}
