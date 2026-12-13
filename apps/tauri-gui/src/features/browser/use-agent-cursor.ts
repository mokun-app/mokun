/**
 * What the agent cursor shows, from the pane state: plays each `agentIntent`
 * seq once and never a stale one (`shouldPlayIntent`), keeps the pointer where
 * the last intent put it, and fades it out 1.5 s after the agent went idle. It
 * only follows the runtime and never holds an action back.
 */

import { useEffect, useRef, useState } from "react";
import {
  rectCenter,
  shouldPlayIntent,
  type BrowserAgentIntentView
} from "../../domain/browser-agent-intent.js";
import type { BrowserPaneView } from "../../domain/browser-pane.js";
import { prefersReducedMotion } from "../../ui/accessibility/prefers-reduced-motion.js";

/**
 * Idle time before the cursor fades out.
 * @provenance design
 */
export const CURSOR_IDLE_MS = 1500;

/**
 * How long a click keeps the arrow pressed (92 %).
 * @provenance design
 */
const PRESS_MS = 140;

/**
 * A drag carries the pointer to its end after the glide to its start.
 * @provenance design
 */
const DRAG_LEG_MS = 360;

export interface AgentCursorState {
  /** The intent whose frame is drawn; null once the runtime dropped it. */
  intent: BrowserAgentIntentView | null;
  /** Hotspot in viewport CSS px. */
  at: { x: number; y: number };
  visible: boolean;
  /** Appears or moves without a glide (first show, reduced motion). */
  jump: boolean;
  /** Rises with each played click: keys the ring. */
  ring: number;
  pressed: boolean;
  /** Drag: the pointer has been carried to the end. */
  atEnd: boolean;
  paused: boolean;
}

interface Played {
  intent: BrowserAgentIntentView;
  at: { x: number; y: number };
  jump: boolean;
}

export function useAgentCursor(
  pane: BrowserPaneView | null,
  receivedAt: number
): AgentCursorState | null {
  const playedSeq = useRef(0);
  const shown = useRef(false);
  const [played, setPlayed] = useState<Played | null>(null);
  const [faded, setFaded] = useState(false);
  const [ring, setRing] = useState(0);
  const [pressed, setPressed] = useState(false);
  const [atEnd, setAtEnd] = useState(false);
  const acting = pane?.agentActing === true;
  const paused = pane?.userDriving === true;
  const intent = pane?.agentIntent;

  useEffect(() => {
    if (!intent || !shouldPlayIntent(intent, playedSeq.current, receivedAt, Date.now())) return;
    playedSeq.current = intent.seq;
    const reduced = prefersReducedMotion();
    setPlayed({
      intent,
      at: rectCenter(intent.rect),
      jump: reduced || !shown.current
    });
    shown.current = true;
    setFaded(false);
    setAtEnd(false);
    if (intent.verb === "click" && !reduced) {
      setRing((count) => count + 1);
      setPressed(true);
    }
  }, [intent, receivedAt]);

  const seq = played?.intent.seq;
  const verb = played?.intent.verb;
  useEffect(() => {
    if (!pressed) return;
    const timer = setTimeout(() => setPressed(false), PRESS_MS);
    return () => clearTimeout(timer);
  }, [pressed, ring]);
  useEffect(() => {
    if (seq === undefined || verb !== "drag") return;
    const timer = setTimeout(() => setAtEnd(true), DRAG_LEG_MS);
    return () => clearTimeout(timer);
  }, [seq, verb]);
  useEffect(() => {
    if (seq === undefined || acting || paused) return;
    const timer = setTimeout(() => {
      setFaded(true);
      shown.current = false;
    }, CURSOR_IDLE_MS);
    return () => clearTimeout(timer);
  }, [seq, acting, paused]);

  if (!played) return null;
  const live = pane?.agentIntent?.seq === played.intent.seq ? pane.agentIntent : null;
  const end = played.intent.to ? rectCenter(played.intent.to) : null;
  return {
    intent: live,
    at: atEnd && end ? end : played.at,
    visible: paused || !faded,
    jump: played.jump && !atEnd,
    ring,
    pressed,
    atEnd,
    paused
  };
}
