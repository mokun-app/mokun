/** What passes between the chat's composer and the rest of the view: a text handed to it, a message sent from it. */

import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";

type ComposerSeed = { text: string; nonce: number } | null;

/** The text the composer starts from; one `handed` over from outside is taken once per nonce. */
export function useComposerSeed(
  handed: ComposerSeed,
  onTaken: (() => void) | undefined
): [ComposerSeed, Dispatch<SetStateAction<ComposerSeed>>] {
  const [seed, setSeed] = useState<ComposerSeed>(null);
  useEffect(() => {
    if (!handed) return;
    setSeed((prev) => ({ text: handed.text, nonce: (prev?.nonce ?? 0) + 1 }));
    onTaken?.();
  }, [handed?.nonce]);
  return [seed, setSeed];
}

/**
 * Counts the sends that reach the transcript, which follows each to its end. A message sent while
 * Mokun works is queued: it stays in the dock and moves nothing.
 */
export function useCountedSends(generating: boolean): {
  count: number;
  around: <Args extends unknown[], Result>(
    send: (...args: Args) => Result
  ) => (...args: Args) => Result;
} {
  const [count, setCount] = useState(0);
  const around = useCallback(
    <Args extends unknown[], Result>(send: (...args: Args) => Result) =>
      (...args: Args): Result => {
        if (!generating) setCount((before) => before + 1);
        return send(...args);
      },
    [generating]
  );
  return { count, around };
}
