/**
 * A failure a later step retried with success: one quiet line, never the danger
 * tone (the retry fixed it). Opening it shows the failed step's own detail.
 */

import type { JSX } from "react";
import { useState } from "react";
import type { ChatStepView } from "../../domain/presentation.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { fontStacks, iconSizes, paletteFor, radii, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { turnActivityMetrics } from "./chat-gutter.js";
import { RowBodies } from "./RowBodies.js";
import { failureHeadline, resolveRowBody } from "./step-body.js";
import { useStepDetailHost } from "./step-detail-host.js";

export function RetryLine({
  mode,
  uiSize,
  steps,
  indent = turnActivityMetrics.columnWidth + turnActivityMetrics.iconTextGap
}: {
  mode: ThemeMode;
  uiSize: number;
  /** The failed steps this line stands for. */
  steps: readonly ChatStepView[];
  indent?: number;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  const detailHost = useStepDetailHost();
  const [open, setOpen] = useState(false);
  const body = resolveRowBody(steps, (id) => detailHost?.messageFor(id) ?? null, undefined);
  if (steps.length === 0) return null;
  const headline = failureHeadline(body?.bodies[0] ?? null);
  const label = uiText("chat.turn.retries", { count: steps.length });
  const text = (
    <>
      <PhosphorGlyph id="arrow-clockwise" size={iconSizes.caption} />
      <span style={{ flexShrink: 0, whiteSpace: "nowrap" }}>{label}</span>
      {headline ? (
        <span
          style={{
            minWidth: 0,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          – {headline}
        </span>
      ) : null}
    </>
  );
  const lineStyle = {
    display: "flex",
    alignItems: "center",
    gap: 6,
    minWidth: 0,
    minHeight: turnActivityMetrics.rowMinHeight,
    fontFamily: fontStacks.chrome,
    fontSize: uiSize - 1,
    lineHeight: 1.2,
    color: palette.warning
  } as const;
  return (
    <div data-role="retry-line" style={{ marginInlineStart: indent, minWidth: 0 }}>
      {body ? (
        <button
          type="button"
          className="cx-hover-row cx-rail-line"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          style={{
            ...lineStyle,
            width: "100%",
            padding: 0,
            border: 0,
            borderRadius: radii.row,
            background: "transparent",
            textAlign: "start",
            cursor: "default"
          }}
        >
          {text}
        </button>
      ) : (
        <div style={lineStyle}>{text}</div>
      )}
      {body && open ? <RowBodies mode={mode} uiSize={uiSize} body={body} indent={0} /> : null}
    </div>
  );
}
