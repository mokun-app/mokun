/** The message a search hit opens its chat at: set before the chat is shown, taken once by its transcript. */

import { useSyncExternalStore } from "react";

interface TranscriptAim {
  sessionId: string;
  messageId: string;
}

let aim: TranscriptAim | null = null;
const listeners = new Set<() => void>();

function setAim(next: TranscriptAim | null): void {
  aim = next;
  for (const listener of listeners) listener();
}

export function aimAtMessage(sessionId: string, messageId: string): void {
  setAim({ sessionId, messageId });
}

/** Called once the transcript follows the aim. */
export function clearAim(): void {
  setAim(null);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The message chat `sessionId` is to open at; null when nothing aims at it. */
export function useTranscriptAim(sessionId: string | null | undefined): string | null {
  const current = useSyncExternalStore(subscribe, () => aim);
  return current !== null && current.sessionId === sessionId ? current.messageId : null;
}
