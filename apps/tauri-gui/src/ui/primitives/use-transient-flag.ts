/** A boolean that raises on `flash()` and falls back after `durationMs` ("Copied" checks). */

import { useCallback, useEffect, useRef, useState } from "react";
import { transientMs } from "../theme/tokens.js";

export function useTransientFlag(durationMs: number = transientMs.copied): [boolean, () => void] {
  const [on, setOn] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const flash = useCallback((): void => {
    window.clearTimeout(timer.current);
    setOn(true);
    timer.current = window.setTimeout(() => setOn(false), durationMs);
  }, [durationMs]);
  return [on, flash];
}
