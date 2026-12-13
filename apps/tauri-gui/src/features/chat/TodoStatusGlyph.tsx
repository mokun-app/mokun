/**
 * Task status glyphs — Swift `TodoItemRow`: filled check (done), a breathing
 * dot (in progress), plain ring (pending), minus ring (cancelled). The rings
 * are SVG in `currentColor` because the icon font has no filled variants.
 */

import type { JSX } from "react";
import type { TodoStatus } from "../../domain/todo.js";
import { usePhaseLockedAnimation } from "../../ui/primitives/use-phase-locked-animation.js";

/** Swift `MokunPulseDot(.breathing)`: the working-chat dot, in step with every other one. */
function BreathingDot({ size }: { size: number }): JSX.Element {
  const ref = usePhaseLockedAnimation<HTMLSpanElement>(true);
  const dot = Math.round(size * 0.6);
  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center"
      }}
    >
      <span
        ref={ref}
        className="cx-pulse-dot"
        data-pulsing="true"
        data-calm="true"
        style={{ width: dot, height: dot }}
      />
    </span>
  );
}

export function TodoStatusGlyph({
  status,
  size
}: {
  status: TodoStatus;
  size: number;
}): JSX.Element {
  if (status === "in_progress") return <BreathingDot size={size} />;
  const ring = <circle cx="8" cy="8" r="6.4" fill="none" stroke="currentColor" strokeWidth="1.3" />;
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {status === "completed" ? (
        <>
          <circle cx="8" cy="8" r="7" fill="currentColor" />
          <path
            d="M4.6 8.2 7 10.5l4.4-4.9"
            fill="none"
            stroke="var(--mokun-panel-background)"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      ) : status === "cancelled" ? (
        <>
          {ring}
          <path d="M5 8h6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        </>
      ) : (
        ring
      )}
    </svg>
  );
}
