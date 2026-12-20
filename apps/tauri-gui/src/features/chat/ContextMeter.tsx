/**
 * Composer context ring — Swift `ChatInputToolbar.inlineContextMeter`: a
 * 17×17 ring (danger tint at the runtime's `critical` usage level, warning
 * while the window size is a guess). Decorative artwork only: the Session
 * button that hosts it carries the accessible name and the numbers.
 */

import type { CSSProperties, JSX } from "react";
import { paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import { formatLocale } from "../../domain/ui-locale.js";
import { uiText } from "../../i18n/ui-text.js";
import { readContextBreakdown, type ContextBreakdown } from "../../domain/context-breakdown.js";

export function contextMeterRatio(contextTokens: number, maxContextTokens: number): number {
  if (!(maxContextTokens > 0)) return 0;
  return Math.min(Math.max(contextTokens / maxContextTokens, 0), 1);
}

/** Runtime `contextWindowSource`: nothing reported the window, the size is a guess. */
export function isContextWindowAssumed(source: unknown): boolean {
  return source === "assumed";
}

/** Runtime `contextUsageLevel`: the one user-facing scale; an absent or unknown value is `normal`. */
export type ContextUsageLevel = "normal" | "elevated" | "critical";

export function readContextUsageLevel(value: unknown): ContextUsageLevel {
  return value === "elevated" || value === "critical" ? value : "normal";
}

/** The composer's context props (ring and popover), read from the stream scalars. */
export function contextMeterProps(scalars: {
  contextTokens?: unknown;
  maxContextTokens?: unknown;
  contextWindowSource?: unknown;
  contextUsageLevel?: unknown;
  taskBudget?: unknown;
  usageLedger?: unknown;
  contextBreakdown?: unknown;
  cacheHitRatio?: unknown;
}): {
  contextTokens: number | null;
  maxContextTokens: number | null;
  contextWindowAssumed: boolean;
  contextUsageLevel: ContextUsageLevel;
  taskBudget: unknown;
  usageLedger: unknown;
  contextBreakdown: ContextBreakdown | null;
  cacheHitRatio: number | null;
} {
  const count = (value: unknown): number | null => (typeof value === "number" ? value : null);
  return {
    contextTokens: count(scalars.contextTokens),
    maxContextTokens: count(scalars.maxContextTokens),
    contextWindowAssumed: isContextWindowAssumed(scalars.contextWindowSource),
    contextUsageLevel: readContextUsageLevel(scalars.contextUsageLevel),
    taskBudget: scalars.taskBudget,
    usageLedger: scalars.usageLedger,
    contextBreakdown: readContextBreakdown(scalars.contextBreakdown),
    cacheHitRatio: typeof scalars.cacheHitRatio === "number" ? scalars.cacheHitRatio : null
  };
}

/** Swift `ContextUsagePresentation.assumedWindowNote` — the same sentence on every client. */
export const ASSUMED_CONTEXT_WINDOW_NOTE = uiText("chat.context.assumedNote");

/** What the composer's context ring and label render; built once from the runtime scalars. */
export interface ContextMeterInput {
  contextTokens: number | null;
  maxContextTokens: number | null;
  /** Runtime `contextWindowSource === "assumed"`: the window size is a guess. */
  assumed: boolean;
  level: ContextUsageLevel;
}

export function contextMeterInput(scalars: {
  contextTokens?: number | null;
  maxContextTokens?: number | null;
  contextWindowAssumed?: boolean;
  contextUsageLevel?: ContextUsageLevel;
}): ContextMeterInput {
  return {
    contextTokens: scalars.contextTokens ?? null,
    maxContextTokens: scalars.maxContextTokens ?? null,
    assumed: scalars.contextWindowAssumed ?? false,
    level: scalars.contextUsageLevel ?? "normal"
  };
}

/** The used share of the context window in whole percent, or null when the window is unknown. */
export function contextMeterPercent(meter: ContextMeterInput): number | null {
  const { contextTokens, maxContextTokens } = meter;
  if (contextTokens === null || maxContextTokens === null || !(maxContextTokens > 0)) return null;
  return Math.round(contextMeterRatio(contextTokens, maxContextTokens) * 100);
}

/** "Context 12,000 / 65,536 tokens (18%)", or null when the window is unknown. */
export function contextMeterLabel(meter: ContextMeterInput): string | null {
  const pct = contextMeterPercent(meter);
  if (pct === null || meter.contextTokens === null || meter.maxContextTokens === null) return null;
  const label = uiText("chat.context.meter", {
    used: meter.contextTokens.toLocaleString(formatLocale),
    max: meter.maxContextTokens.toLocaleString(formatLocale),
    pct
  });
  return meter.assumed
    ? uiText("chat.context.meterAssumed", { label, note: ASSUMED_CONTEXT_WINDOW_NOTE })
    : label;
}

export interface ContextRingProps {
  mode: ThemeMode;
  meter: ContextMeterInput;
}

/** Critical wins; a guessed window is a warning. */
export function contextMeterColor(mode: ThemeMode, meter: ContextMeterInput): string {
  const palette = paletteFor(mode);
  return meter.level === "critical"
    ? palette.danger
    : meter.assumed
      ? palette.warning
      : palette.inkMuted;
}

export function ContextRing({ mode, meter }: ContextRingProps): JSX.Element {
  const ratio = contextMeterRatio(meter.contextTokens ?? 0, meter.maxContextTokens ?? 0);
  const ring = contextMeterColor(mode, meter);
  // SwiftUI `Circle().stroke` centers the 3.6pt stroke on the 17pt frame's
  // inscribed circle, so the painted ring overhangs the frame by half a stroke.
  const frame = 17;
  const stroke = 3.6;
  const size = frame + stroke;
  const r = frame / 2;
  const c = 2 * Math.PI * r;
  const dash = c * ratio;
  const svgStyle: CSSProperties = {
    width: size,
    height: size,
    display: "block",
    transform: "rotate(-90deg)"
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      style={svgStyle}
      aria-hidden="true"
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={ring}
        strokeOpacity={0.22}
        strokeWidth={stroke}
      />
      {/* Swift `trim(from: 0, to: 0)` draws nothing — a round cap would paint a dot. */}
      {ratio > 0 ? (
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={ring}
          strokeOpacity={0.92}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${dash} ${c - dash}`}
          className="cx-spring"
        />
      ) : null}
    </svg>
  );
}
