/**
 * The moment a comment pin carries on a motion page. A pin belongs to the
 * film time the reader picked its element at — not to the time the comment is
 * finally typed, by which a playing film has moved on. `track` follows the
 * film the page agent reports, `capture` runs when an element is picked, and
 * `picked` is what the pin saved next carries (null on a page without a film).
 */

import { useMemo, useRef } from "react";
import {
  motionMomentAt,
  type DesignMotionMoment,
  type DesignMotionState
} from "../domain/design-motion.js";

export interface DesignMotionMoments {
  track: (state: DesignMotionState | null) => void;
  capture: () => void;
  picked: () => DesignMotionMoment | null;
}

export function useDesignMotionMoments(): DesignMotionMoments {
  const latest = useRef<DesignMotionState | null>(null);
  const picked = useRef<DesignMotionMoment | null>(null);
  return useMemo(
    () => ({
      track: (state) => {
        latest.current = state;
      },
      capture: () => {
        picked.current = motionMomentAt(latest.current);
      },
      picked: () => picked.current
    }),
    []
  );
}
