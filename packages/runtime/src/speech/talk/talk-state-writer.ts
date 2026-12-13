/** Writes the `talk` field of a conversation's state: the being's phase, caption and status. */

import type { TalkPhase, TalkSessionPorts, TalkState } from "./talk-types.js";

type TalkPatch = { [K in keyof TalkState]?: TalkState[K] | undefined };

export interface TalkStateWriter {
  current(): TalkState;
  /** Merges `change` (an `undefined` value removes the key); no write when nothing changed. */
  patch(change: TalkPatch): void;
  setPhase(phase: TalkPhase): void;
}

export function createTalkStateWriter(
  store: TalkSessionPorts["store"],
  initial: () => TalkState
): TalkStateWriter {
  const current = (): TalkState => store.getState().talk ?? initial();

  function patch(change: TalkPatch): void {
    store.setState((prev) => {
      const base = prev.talk ?? initial();
      const next = { ...base, ...change } as TalkState;
      for (const key of Object.keys(next) as Array<keyof TalkState>) {
        if (next[key] === undefined) delete next[key];
      }
      const keys = new Set([...Object.keys(base), ...Object.keys(next)]) as Set<keyof TalkState>;
      const same = [...keys].every((key) => base[key] === next[key]);
      return same && prev.talk ? prev : { ...prev, talk: next };
    });
  }

  return {
    current,
    patch,
    setPhase(phase) {
      if (current().phase !== phase) patch({ phase });
    }
  };
}
