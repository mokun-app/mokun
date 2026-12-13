/**
 * The one entrance for a new surface (tab, project, page) — Swift
 * `shellSurfaceTransition` (ShellChrome.swift): the content fades in with a
 * short rise over `motion.standard` when `transitionKey` changes; nothing on
 * first mount, nothing under reduced motion. Children are never re-keyed, so
 * state, scroll position and a running stream survive and nothing mounts
 * twice. Wrap the main content only — never the sidebar, titlebar or a
 * companion holding a live web view (an animated opacity re-composites it
 * every frame).
 */

import { prefersReducedMotion } from "../../ui/accessibility/prefers-reduced-motion.js";
import { useLayoutEffect, useRef, type CSSProperties, type JSX, type ReactNode } from "react";
import { motion } from "../../ui/theme/tokens.js";

export interface SurfaceTransitionProps {
  /** `surfaceTransitionKey(...)`, or a page id. */
  transitionKey: string;
  children: ReactNode;
  style?: CSSProperties;
}

const ANIMATION_NAME = "cx-surface-in";

export function SurfaceTransition({
  transitionKey,
  children,
  style
}: SurfaceTransitionProps): JSX.Element {
  const ref = useRef<HTMLDivElement | null>(null);
  const shownKey = useRef(transitionKey);

  useLayoutEffect(() => {
    if (shownKey.current === transitionKey) return;
    shownKey.current = transitionKey;
    const element = ref.current;
    if (!element || prefersReducedMotion()) return;
    // Restart: a key change mid-entrance plays from the start again.
    element.style.animation = "none";
    void element.offsetWidth;
    element.style.animation = `${ANIMATION_NAME} ${motion.standard} backwards`;
    // Cleared once played: a CSS animation would replay whenever an ancestor
    // returns from `display: none` (the exclusive companion split).
    const clear = (event: AnimationEvent): void => {
      if (event.target !== element || event.animationName !== ANIMATION_NAME) return;
      element.style.animation = "";
      element.removeEventListener("animationend", clear);
      element.removeEventListener("animationcancel", clear);
    };
    element.addEventListener("animationend", clear);
    element.addEventListener("animationcancel", clear);
    return () => {
      element.removeEventListener("animationend", clear);
      element.removeEventListener("animationcancel", clear);
    };
  }, [transitionKey]);

  return (
    <div
      ref={ref}
      data-surface-transition=""
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
        position: "relative",
        ...style
      }}
    >
      {children}
    </div>
  );
}
