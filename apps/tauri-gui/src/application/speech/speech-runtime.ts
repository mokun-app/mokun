/**
 * The speech plane's view of the runtime: the typed calls, the connection the shell streams
 * through, the chat on screen and the runtime's `talk` state for it. The app binds one port
 * (`AppProviders`); read-aloud and talk mode read it from here, so neither imports the store.
 */

import type { ChatStore } from "../chat-store.js";
import { readTalkState, sameTalkState, type TalkState } from "../../domain/talk-state.js";
import { createSpeechApi, type SpeechApi } from "./speech-api.js";

export interface SpeechRuntimePort {
  readonly api: SpeechApi;
  /** The native connection the stream and microphone routes go through; null before connect. */
  connectionId(): string | null;
  /** The chat on screen (talk and read-aloud are scoped to it). */
  focusedSessionId(): string | null;
  /** The runtime's `talk` state of the chat on screen; null = talk mode off there. */
  talkState(): TalkState | null;
  /** Notified on every store change (chat focus, connection, talk state). */
  subscribe(listener: () => void): () => void;
}

export function speechPortFromChatStore(store: ChatStore): SpeechRuntimePort {
  const api = createSpeechApi((method, params, options) =>
    store.executeRaw(method, params, options)
  );
  let lastRaw: unknown;
  let last: TalkState | null = null;
  return {
    api,
    connectionId: () => store.getSnapshot().stream.connectionId,
    focusedSessionId: () => store.getSnapshot().focusedSessionId,
    talkState() {
      const raw = store.getSnapshot().stream.scalars.talk;
      if (raw === lastRaw) return last;
      const next = readTalkState(raw);
      lastRaw = raw;
      // A patch that repeats the state keeps the reference, so readers do not re-render.
      if (!sameTalkState(last, next)) last = next;
      return last;
    },
    subscribe: (listener) => store.subscribe(listener)
  };
}

let bound: SpeechRuntimePort | null = null;
const bindListeners = new Set<() => void>();

/** Binds the app's port; returns the unbind (a newer bind is left alone). */
export function bindSpeechRuntime(port: SpeechRuntimePort): () => void {
  bound = port;
  for (const listener of bindListeners) listener();
  return () => {
    if (bound === port) {
      bound = null;
      for (const listener of bindListeners) listener();
    }
  };
}

export function currentSpeechRuntime(): SpeechRuntimePort | null {
  return bound;
}

/** Notified when a port is bound or unbound. */
export function subscribeSpeechBinding(listener: () => void): () => void {
  bindListeners.add(listener);
  return () => {
    bindListeners.delete(listener);
  };
}
