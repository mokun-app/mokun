import type { JSX } from "react";
import type { ChatStepView } from "../../domain/presentation.js";
import { Icon } from "../../ui/icons/Icon.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { iconSizes, paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import { turnActivityMetrics } from "./chat-gutter.js";

/** Three dots that wipe left to right, driven by CSS (`cx-ellipsis-dot`); all lit under reduced motion. */
export function ActivityEllipsis({ size }: { size: number }): JSX.Element {
  const dot = Math.max(2, Math.round(size / 6));
  return (
    <span
      data-role="activity-ellipsis"
      aria-hidden="true"
      style={{ display: "inline-flex", alignItems: "center", gap: dot, height: size }}
    >
      {[1, 2, 3].map((index) => (
        <span
          key={index}
          className="cx-ellipsis-dot"
          data-dot={index}
          style={{
            width: dot,
            height: dot,
            borderRadius: "50%",
            background: "currentColor"
          }}
        />
      ))}
    </span>
  );
}

/** Which glyph a step shows: a swap between kinds cross-fades, the same kind never does. */
export function stepGlyphKind(step: ChatStepView): string {
  if (step.phase === "failed" || step.phase === "cancelled") return step.phase;
  if (step.kind === "tool" && (step.phase === "running" || step.phase === "pending")) return "dots";
  return step.kind === "thinking" ? "memory" : step.icon;
}

/** Swift `TurnStepGlyph` (static glyphs; the running pulse is the verb itself). */
export function StepGlyph({ mode, step }: { mode: ThemeMode; step: ChatStepView }): JSX.Element {
  const palette = paletteFor(mode);
  const size = turnActivityMetrics.iconSize - 1;
  if (step.phase === "failed" || step.phase === "cancelled") {
    const failed = step.phase === "failed";
    return (
      <span style={{ color: failed ? palette.danger : palette.railInk, display: "inline-flex" }}>
        <PhosphorGlyph id={failed ? "x" : "minus-circle"} size={iconSizes.caption} />
      </span>
    );
  }
  if (step.kind === "tool" && (step.phase === "running" || step.phase === "pending")) {
    return (
      <span style={{ color: palette.railInk, display: "inline-flex" }}>
        <ActivityEllipsis size={turnActivityMetrics.iconSize} />
      </span>
    );
  }
  const ink = step.tone === "warning" ? palette.warning : palette.railInk;
  return (
    <span style={{ color: ink, display: "inline-flex" }}>
      <Icon id={step.kind === "thinking" ? "memory" : step.icon} size={size} />
    </span>
  );
}
