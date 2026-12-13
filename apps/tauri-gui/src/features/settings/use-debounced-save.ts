/**
 * One pending trailing-edge save: a new `schedule` replaces the previous one,
 * and unmounting runs the pending save instead of dropping the last edit.
 */

import { useEffect, useRef } from "react";

export interface DebouncedSave {
  schedule: (save: () => void) => void;
  cancel: () => void;
}

export function useDebouncedSave(delayMs: number): DebouncedSave {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<(() => void) | null>(null);
  const api = useRef<DebouncedSave | null>(null);
  api.current ??= {
    cancel: () => {
      if (timer.current) clearTimeout(timer.current);
      pending.current = null;
    },
    schedule: (save) => {
      api.current?.cancel();
      pending.current = save;
      timer.current = setTimeout(() => {
        pending.current = null;
        save();
      }, delayMs);
    }
  };
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      pending.current?.();
    },
    []
  );
  return api.current;
}
