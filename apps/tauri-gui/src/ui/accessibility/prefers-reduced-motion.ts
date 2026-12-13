/**
 * The one reader of `prefers-reduced-motion`. `prefersReducedMotion()` is the
 * point-in-time answer for event handlers and effects that start an animation;
 * `usePrefersReducedMotion()` re-renders when the user flips the system
 * setting (globals.css already zeroes CSS transitions and animations).
 */

import { useSyncExternalStore } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

function query(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  return window.matchMedia(QUERY);
}

export function prefersReducedMotion(): boolean {
  return query()?.matches === true;
}

function subscribe(onChange: () => void): () => void {
  const list = query();
  list?.addEventListener?.("change", onChange);
  return () => list?.removeEventListener?.("change", onChange);
}

export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, prefersReducedMotion, () => false);
}
