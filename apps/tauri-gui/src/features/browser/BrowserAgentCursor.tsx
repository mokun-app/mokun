/**
 * The agent on the page: a pointer with a `>_ Mokun` label, the target frame
 * with its halo, the click ring and the drag trail, drawn over the frame from
 * the runtime's `agentIntent` (`use-agent-cursor.ts`). The page does not follow
 * the app theme, so every colour is the light palette's: `accentFill` body,
 * `onAccent` contour and label, `accent` for the lines. Fixed size in pane
 * pixels, whatever the page zoom. Decorative: the agent dock announces.
 */

import { useMemo, useRef, type CSSProperties, type JSX } from "react";
import {
  glideMs,
  intentToBox,
  rectCenter,
  type BrowserIntentRect,
  type BrowserIntentVerb
} from "../../domain/browser-agent-intent.js";
import type { BrowserPaneView, FittedImage } from "../../domain/browser-pane.js";
import { uiText } from "../../i18n/ui-text.js";
import {
  layers,
  lineHeights,
  motion,
  paletteFor,
  radii,
  sizeStyle,
  weights,
  withAlpha
} from "../../ui/theme/tokens.js";
import { usePrefersReducedMotion } from "../../ui/accessibility/prefers-reduced-motion.js";
import { useAgentCursor } from "./use-agent-cursor.js";

const ARROW = "M5 4L19 10.8Q13.2 12.4 11 19Z";
/**
 * Arrow edge in pane px, whatever the page zoom.
 * @provenance design
 */
const ARROW_SIZE = 20;
/** The rounded tip of the arrow on its 24 grid. */
const HOTSPOT = { x: (2.8 * ARROW_SIZE) / 24, y: (1.6 * ARROW_SIZE) / 24 };
const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
/**
 * How far the target frame stands off the element.
 * @provenance design
 */
const FRAME_GROW = 3;

const VERB_TEXT: Record<BrowserIntentVerb, () => string> = {
  click: () => uiText("browser.agent.verbClick"),
  type: () => uiText("browser.agent.verbType"),
  hover: () => uiText("browser.agent.verbHover"),
  drag: () => uiText("browser.agent.verbDrag"),
  scroll: () => uiText("browser.agent.verbScroll"),
  select: () => uiText("browser.agent.verbSelect")
};

export interface BrowserAgentCursorProps {
  pane: BrowserPaneView | null;
  receivedAt: number;
  fitted: FittedImage;
  viewport: { width: number; height: number };
}

export function BrowserAgentCursor({
  pane,
  receivedAt,
  fitted,
  viewport
}: BrowserAgentCursorProps): JSX.Element | null {
  const state = useAgentCursor(pane, receivedAt);
  const reduced = usePrefersReducedMotion();
  const point = state ? intentToBox({ ...state.at, width: 0, height: 0 }, fitted, viewport) : null;
  const previous = useRef(point);
  const glide = useMemo(() => {
    const from = previous.current;
    return from && point ? glideMs(Math.hypot(point.x - from.x, point.y - from.y)) : 0;
  }, [point?.x, point?.y]);
  previous.current = point;
  if (!state || !point) return null;

  const palette = paletteFor("light");
  const ink = palette.onAccent;
  const intent = state.intent;
  const rect = intent ? intentToBox(intent.rect, fitted, viewport) : null;
  const end = intent?.to ? intentToBox(intent.to, fitted, viewport) : null;
  const parked = intent?.verb === "type";
  const verb = intent ? VERB_TEXT[intent.verb]() : null;
  const label = state.paused ? uiText("browser.agent.paused") : verb;
  const waiting = pane?.agentActing === true && !state.paused && !reduced;
  const moves = !state.jump && !reduced;
  return (
    <div
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        pointerEvents: "none",
        zIndex: layers.raised,
        opacity: state.visible ? 1 : 0,
        transition: reduced ? "none" : `opacity ${motion.standard}`
      }}
    >
      {rect && !state.paused ? (
        <TargetFrame rect={rect} line={palette.accent} type={parked} />
      ) : null}
      {rect && end && intent?.verb === "drag" ? (
        <DragTrail from={rectCenter(rect)} to={rectCenter(end)} line={palette.accent} />
      ) : null}
      <div
        data-agent-cursor=""
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          transform: `translate(${point.x}px, ${point.y}px)`,
          transition: moves ? `transform ${glide}ms ${EASE}` : "none",
          opacity: parked || state.paused ? 0.55 : 1
        }}
      >
        {state.ring > 0 && !reduced ? (
          <span
            key={state.ring}
            className="cx-agent-ring"
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: 28,
              height: 28,
              borderRadius: radii.pill,
              border: `2px solid ${palette.accentFill}`
            }}
          />
        ) : null}
        <svg
          width={ARROW_SIZE}
          height={ARROW_SIZE}
          viewBox="0 0 24 24"
          style={{
            position: "absolute",
            left: -HOTSPOT.x,
            top: -HOTSPOT.y,
            overflow: "visible",
            transform: state.pressed ? "scale(0.92)" : "none",
            transformOrigin: `${HOTSPOT.x}px ${HOTSPOT.y}px`,
            filter: `drop-shadow(0 1px 2px ${withAlpha(ink, 0.3)})`
          }}
        >
          <path d={ARROW} fill={ink} stroke={ink} strokeWidth={6.6} strokeLinejoin="round" />
          <path
            d={ARROW}
            fill={state.paused ? palette.inkMuted : palette.accentFill}
            stroke={state.paused ? palette.inkMuted : palette.accentFill}
            strokeWidth={3}
            strokeLinejoin="round"
          />
        </svg>
        <span style={labelStyle(ink, palette.panelBackground)}>
          <span style={{ color: palette.accentFill, fontWeight: weights.bold }}>
            {">"}
            <span className={waiting ? "cx-agent-blink" : undefined}>_</span>
          </span>
          Mokun
          {label ? ` · ${label}` : ""}
        </span>
      </div>
    </div>
  );
}

function labelStyle(ink: string, cream: string): CSSProperties {
  return {
    position: "absolute",
    left: 14,
    top: 16,
    lineHeight: lineHeights.badge,
    padding: "2px 8px",
    borderRadius: radii.cluster,
    background: ink,
    color: cream,
    ...sizeStyle("badge"),
    fontWeight: weights.semibold,
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    whiteSpace: "nowrap",
    boxShadow: `0 0 0 1px ${withAlpha(cream, 0.9)}`
  };
}

function TargetFrame({
  rect,
  line,
  type
}: {
  rect: BrowserIntentRect;
  line: string;
  type: boolean;
}): JSX.Element | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  return (
    <div
      key={`${rect.x}:${rect.y}`}
      className="cx-fade-in"
      style={{
        position: "absolute",
        left: rect.x - FRAME_GROW,
        top: rect.y - FRAME_GROW,
        width: rect.width + FRAME_GROW * 2,
        height: rect.height + FRAME_GROW * 2,
        boxSizing: "border-box",
        border: `2px solid ${line}`,
        borderRadius: radii.row,
        boxShadow: `0 0 0 5px ${withAlpha(line, 0.18)}`
      }}
    >
      {type ? (
        <span
          className="cx-agent-blink"
          style={{
            position: "absolute",
            left: 7,
            top: 5,
            bottom: 5,
            width: 2,
            background: line
          }}
        />
      ) : null}
    </div>
  );
}

function DragTrail({
  from,
  to,
  line
}: {
  from: { x: number; y: number };
  to: { x: number; y: number };
  line: string;
}): JSX.Element {
  return (
    <svg style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
      <line
        x1={from.x}
        y1={from.y}
        x2={to.x}
        y2={to.y}
        stroke={line}
        strokeWidth={2}
        strokeDasharray="5 5"
        strokeLinecap="round"
      />
    </svg>
  );
}
