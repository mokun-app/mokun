/**
 * Pins an element's running CSS animations to the document timeline's origin,
 * so every element that plays the same keyframes is in the same phase however
 * late it mounted — several working chats' status dots pulse in step.
 */

import { useLayoutEffect, useRef, type RefObject } from "react";

export function phaseLockAnimations(element: Element): void {
  if (typeof element.getAnimations !== "function") return;
  for (const animation of element.getAnimations()) animation.startTime = 0;
}

/**
 * Locks on mount and whenever `active` turns on, and again on every
 * `animationstart` — the browser restarts a CSS animation on its own when an
 * ancestor was hidden and shown again.
 */
export function usePhaseLockedAnimation<T extends Element>(active: boolean): RefObject<T | null> {
  const ref = useRef<T | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!active || !element) return;
    phaseLockAnimations(element);
    const relock = (): void => phaseLockAnimations(element);
    element.addEventListener("animationstart", relock);
    return () => element.removeEventListener("animationstart", relock);
  }, [active]);
  return ref;
}
