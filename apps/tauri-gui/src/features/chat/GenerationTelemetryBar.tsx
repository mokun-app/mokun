/**
 * Live generation status line — Swift `ChatGenerationStatusLine` microcopy
 * (whimsical idle / active tool / prefill / compacting). Numeric tok/s
 * telemetry is intentionally omitted (Swift omits it from this chrome).
 */

import type { JSX } from "react";
import { memo, useEffect, useState } from "react";
import type { ShownGenerationPhase } from "@mokun/runtime/ipc/browser";
import type { PatchableScalarKey } from "../../application/chat-stream-reducer.js";
import {
  GENERATION_IDLE_PHRASE_CYCLE_MS,
  failedNotice,
  generationStatusLabel,
  resolveGenerationStatus,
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
  /** The live rail ends in a group whose header says what happens now. */
  railLine?: boolean;
}

function GenerationTelemetryBarView({
  mode,
  generating,
  scalars,
  loadingText,
  streamingText = null,
  surface = "code",
  railLine = false
}: GenerationTelemetryBarProps): JSX.Element | null {
  const palette = paletteFor(mode);
  const { chatFontSize } = useChatAppearancePrefs();
  const status = resolveGenerationStatus({
    generating,
    generationPhase: readString(scalars.generationPhase) as ShownGenerationPhase | null,
    generationNotice: readString(scalars.generationNotice),
    generationFailureKind: readString(scalars.generationFailureKind),
    loadingText,
    promptProgress: readNumber(scalars.promptProgress),
    activeTool: readString(scalars.activeTool),
    streamingText,
    surface,
    railLine
  });
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (status.kind !== "whimsicalIdle") return;
    const timer = window.setInterval(() => setNow(Date.now()), GENERATION_IDLE_PHRASE_CYCLE_MS);
    return () => window.clearInterval(timer);
  }, [status.kind]);

  const label = generationStatusLabel(status, now, surface, readSubmitTopic(scalars.submitTopic));
  if (!label) return null;
  const detail = status.kind === "failed" ? failedNotice(status).detail : null;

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
          <ActivityEllipsis size={turnActivityMetrics.iconSize} />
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
        {detail ? (
          <span style={{ minWidth: 0, color: palette.inkMuted, overflowWrap: "anywhere" }}>
            {detail}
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
  "generationFailureKind",
  "promptProgress",
  "activeTool",
  "submitTopic"
] as const satisfies readonly PatchableScalarKey[];

/**
 * The line reads six scalars and only whether answer text has started, so it
 * skips the per-token `scalars` / `streamingText` churn of its parent.
 */
function sameTelemetry(a: GenerationTelemetryBarProps, b: GenerationTelemetryBarProps): boolean {
  return (
    a.mode === b.mode &&
    a.generating === b.generating &&
    a.surface === b.surface &&
    a.railLine === b.railLine &&
    streamingStarted(a) === streamingStarted(b) &&
    TELEMETRY_SCALARS.every((key) => Object.is(a.scalars[key], b.scalars[key]))
  );
}

export const GenerationTelemetryBar = memo(GenerationTelemetryBarView, sameTelemetry);
