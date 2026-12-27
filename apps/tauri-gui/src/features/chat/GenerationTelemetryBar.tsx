/**
 * Live generation status line — Swift `ChatGenerationStatusLine` microcopy
 * (whimsical idle / running call / prefill / compacting / failure). Numeric tok/s
 * telemetry is intentionally omitted (Swift omits it from this chrome).
 */

import type { JSX } from "react";
import { memo, useEffect, useState } from "react";
import type { ShownGenerationPhase } from "@mokun/runtime/ipc/browser";
import type { PatchableScalarKey } from "../../application/chat-stream-reducer.js";
import {
  GENERATION_IDLE_PHRASE_CYCLE_MS,
  generationStatusLabel,
  resolveGenerationStatus,
  type GenerationStatusKind,
  type GenerationSurface
} from "../../domain/generation-status.js";
import {
  fontStacks,
  paletteFor,
  proseMatchedSize,
  typeScale,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { windowAxisColumnStyle } from "../../ui/primitives/window-axis.js";
import { chatGutter, turnActivityMetrics } from "./chat-gutter.js";
import { ActivityEllipsis } from "./StepGlyph.js";
import { useChatAppearancePrefs } from "./use-chat-appearance-prefs.js";
import { FailureGlyph } from "./FailureGlyph.js";
import { runningCallLine } from "./turn-group-header.js";
import type { LiveRail } from "./use-live-rail.js";
import { readSubmitTopic } from "../../domain/submit-topic.js";

function readNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function readString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export interface GenerationTelemetryBarProps {
  mode: ThemeMode;
  generating: boolean;
  scalars: Partial<Record<PatchableScalarKey, unknown>>;
  /** `LocalEngineStatus.loadingText`. */
  loadingText?: string | undefined;
  streamingText?: string | null;
  surface?: GenerationSurface;
  live?: LiveRail | undefined;
}

function barStatus({
  generating,
  scalars,
  loadingText,
  streamingText = null,
  surface = "code",
  live
}: Omit<GenerationTelemetryBarProps, "mode">): GenerationStatusKind {
  return resolveGenerationStatus({
    generating,
    generationPhase: readString(scalars.generationPhase) as ShownGenerationPhase | null,
    generationNotice: readString(scalars.generationNotice),
    loadingText,
    promptProgress: readNumber(scalars.promptProgress),
    runningLine: live?.runningStep ? runningCallLine(live.runningStep) : null,
    streamingText,
    surface,
    railLine: live?.hasHeader === true
  });
}

/** The time the idle phrase is picked for; it ticks only while that line shows. */
function useIdleClock(ticking: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    const timer = window.setInterval(() => setNow(Date.now()), GENERATION_IDLE_PHRASE_CYCLE_MS);
    return () => window.clearInterval(timer);
  }, [ticking]);
  return now;
}

function GenerationTelemetryBarView({
  mode,
  generating,
  scalars,
  loadingText,
  streamingText = null,
  surface = "code",
  live
}: GenerationTelemetryBarProps): JSX.Element | null {
  const palette = paletteFor(mode);
  const { chatFontSize } = useChatAppearancePrefs();
  const status = barStatus({ generating, scalars, loadingText, streamingText, surface, live });
  const now = useIdleClock(status.kind === "whimsicalIdle");
  const failure = status.kind === "failed" ? (live?.failure ?? null) : null;
  // The failure row in the transcript says it; a second line would repeat it.
  if (failure && live?.failureShown) return null;
  const label =
    failure?.title ??
    generationStatusLabel(status, now, surface, readSubmitTopic(scalars.submitTopic));
  if (!label) return null;

  return (
    <div style={{ padding: "0 24px" }}>
      <div
        role="status"
        aria-live="polite"
        style={{
          ...windowAxisColumnStyle(typeScale.contentColumnWidth),
          display: "flex",
          alignItems: "flex-start",
          gap: turnActivityMetrics.iconTextGap,
          padding: `2px 10px 6px ${chatGutter.rowHorizontal}px`,
          fontFamily: fontStacks.chrome,
          fontSize: proseMatchedSize(chatFontSize),
          lineHeight: 1.2,
          color: palette.railInk
        }}
      >
        <span
          style={{
            width: turnActivityMetrics.columnWidth,
            minHeight: turnActivityMetrics.rowMinHeight,
            flexShrink: 0,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center"
          }}
        >
          {failure ? (
            <FailureGlyph icon={failure.icon} size={turnActivityMetrics.iconSize} />
          ) : (
            <ActivityEllipsis size={turnActivityMetrics.iconSize} />
          )}
        </span>
        <span
          style={{
            minWidth: 0,
            minHeight: turnActivityMetrics.rowMinHeight,
            display: "inline-flex",
            alignItems: "center"
          }}
        >
          {label}
        </span>
        {failure?.detail ? (
          <span style={{ minWidth: 0, color: palette.inkMuted, overflowWrap: "anywhere" }}>
            {failure.detail}
          </span>
        ) : null}
      </div>
    </div>
  );
}

const streamingStarted = (props: GenerationTelemetryBarProps): boolean =>
  (props.streamingText ?? "").trim().length > 0;

const TELEMETRY_SCALARS = [
  "generationPhase",
  "generationNotice",
  "promptProgress",
  "submitTopic"
] as const satisfies readonly PatchableScalarKey[];

const sameLive = (a: LiveRail | undefined, b: LiveRail | undefined): boolean =>
  a?.hasHeader === b?.hasHeader &&
  a?.runningStep === b?.runningStep &&
  a?.failureShown === b?.failureShown &&
  a?.failure?.title === b?.failure?.title &&
  a?.failure?.detail === b?.failure?.detail &&
  a?.failure?.icon === b?.failure?.icon;

/**
 * The line reads a few scalars, the live turn's facts and only whether answer text has started,
 * so it skips the per-token `scalars` / `streamingText` churn of its parent.
 */
function sameTelemetry(a: GenerationTelemetryBarProps, b: GenerationTelemetryBarProps): boolean {
  return (
    a.mode === b.mode &&
    a.generating === b.generating &&
    a.surface === b.surface &&
    sameLive(a.live, b.live) &&
    streamingStarted(a) === streamingStarted(b) &&
    TELEMETRY_SCALARS.every((key) => Object.is(a.scalars[key], b.scalars[key]))
  );
}

export const GenerationTelemetryBar = memo(GenerationTelemetryBarView, sameTelemetry);
