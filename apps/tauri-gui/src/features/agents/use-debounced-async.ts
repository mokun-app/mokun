/**
 * Runs an async lookup `delayMs` after its `key` last changed and returns the
 * latest answer for the current key (never an older one). A null key clears
 * the answer; a lookup that rejects answers null. Used by the editor's lookups that follow typing: the grants
 * sentence and the trigger preview.
 */

import { useEffect, useRef, useState } from "react";

/**
 * Pause after the last keystroke before the runtime is asked.
 * @provenance design Short enough to feel live, long enough for one request per word typed.
 */
export const LOOKUP_DEBOUNCE_MS = 400;

export interface DebouncedAnswer<T> {
  value: T | null;
  /** The key changed and its answer is not here yet. */
  pending: boolean;
}

export function useDebouncedAsync<T>(
  key: string | null,
  load: () => Promise<T>,
  delayMs: number = LOOKUP_DEBOUNCE_MS
): DebouncedAnswer<T> {
  const [answer, setAnswer] = useState<{ key: string; value: T | null } | null>(null);
  const loader = useRef(load);
  loader.current = load;

  useEffect(() => {
    if (key === null) return undefined;
    let current = true;
    const timer = setTimeout(() => {
      // A lookup that threw is answered with nothing: never left pending.
      void loader
        .current()
        .catch(() => null)
        .then((value) => {
          if (current) setAnswer({ key, value });
        });
    }, delayMs);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [key, delayMs]);

  if (key === null) return { value: null, pending: false };
  return answer?.key === key
    ? { value: answer.value, pending: false }
    : { value: null, pending: true };
}
