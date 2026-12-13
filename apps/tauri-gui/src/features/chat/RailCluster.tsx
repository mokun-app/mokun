/**
 * The trailing cluster of a rail row (Swift `TurnCursorStepLine` facts): chips, outcome and diff
 * badges right-aligned at the row's edge. A settled row's duration lies in the same place and
 * replaces the facts while the pointer is over the row (`cx-rail-cluster`, globals.css); a running
 * row's ticking clock is one of the facts, once it has run a few seconds.
 */

import type { JSX, ReactNode } from "react";
import type { ChatStepView } from "../../domain/presentation.js";
import { subAgentElapsedLabel } from "../../domain/sub-agents.js";
import { typeScale } from "../../ui/theme/tokens.js";
import { useNow } from "./SubAgentStatusGlyph.js";
import { MIN_RUNNING_SECONDS, runningStepSince, settledStepSeconds } from "./step-time.js";

export function RailCluster({
  steps,
  uiSize,
  children
}: {
  /** The steps the row's time covers; empty for a thinking row in flight. */
  steps: readonly ChatStepView[];
  uiSize: number;
  /** The row's facts. */
  children?: ReactNode;
}): JSX.Element {
  const settled = settledStepSeconds(steps);
  const since = settled === null ? runningStepSince(steps) : null;
  const now = useNow(since !== null);
  const running = since === null ? 0 : Math.max(0, Math.floor((now - since) / 1000));
  const clock = since !== null && running >= MIN_RUNNING_SECONDS ? running : null;
  return (
    <span
      data-role="rail-cluster"
      className="cx-rail-cluster"
      data-timed={settled !== null}
      style={{
        fontSize: Math.min(typeScale.caption, uiSize),
        fontVariantNumeric: "tabular-nums",
        whiteSpace: "nowrap"
      }}
    >
      <span
        className="cx-rail-facts"
        style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
      >
        {children}
        {clock !== null ? (
          <span data-role="step-time" className="cx-xfade-in">
            {subAgentElapsedLabel(0, clock * 1000)}
          </span>
        ) : null}
      </span>
      {settled !== null ? (
        <span data-role="step-time" className="cx-rail-duration">
          {subAgentElapsedLabel(0, settled * 1000)}
        </span>
      ) : null}
    </span>
  );
}
