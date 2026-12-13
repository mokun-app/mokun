/**
 * The generating stage's presence over the Design preview: held per
 * `stageHeld`, mounted for one fade longer once released (instantly under
 * reduced motion), so the page crossfades in from the stage.
 */

import { useEffect, useRef, useState } from "react";

import { usePrefersReducedMotion } from "../../ui/accessibility/prefers-reduced-motion.js";
import { motionDuration } from "../../ui/theme/tokens.js";
import { stageHeld, type StageInput } from "./design-stage-phase.js";

export interface StageLayer {
  /** The stage is in the tree. */
  mounted: boolean;
  /** The stage is fading out over the page. */
  leaving: boolean;
}

export function useStageLayer(input: Omit<StageInput, "held">): StageLayer {
  const reduced = usePrefersReducedMotion();
  const [held, setHeld] = useState(false);
  const next = stageHeld({ ...input, held });
  if (next !== held) setHeld(next);
  const [fading, setFading] = useState(false);
  const wasHeld = useRef(false);
  useEffect(() => {
    const released = wasHeld.current && !held;
    wasHeld.current = held;
    if (held || !released || reduced) {
      setFading(false);
      return;
    }
    setFading(true);
    const id = window.setTimeout(() => setFading(false), motionDuration.fade);
    return () => window.clearTimeout(id);
  }, [held, reduced]);
  return { mounted: held || fading, leaving: !held && fading };
}
