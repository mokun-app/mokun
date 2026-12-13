/**
 * Sub-agent status glyph — Swift `SubAgentStatusGlyph`: a sonar pulse
 * (`.cx-sonar`, globals.css) while running, a tinted check / cross / stop badge
 * once the run ended. Shared by the timeline row and the detail dialog.
 */

import type { JSX } from "react";
import { useEffect, useState } from "react";
import type { SubAgentBlockStatus } from "../../domain/sub-agents.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { paletteFor, tintColor, withAlpha, type ThemeMode } from "../../ui/theme/tokens.js";

export function subAgentStatusTint(status: SubAgentBlockStatus, mode: ThemeMode): string {
  const palette = paletteFor(mode);
  if (status === "failed") return palette.danger;
  if (status === "interrupted") return tintColor(mode, "orange");
  if (status === "completed") return palette.success;
  return palette.accent;
}

/** Swift `SubAgentStatusGlyph`: sonar pulse while running, tinted badge after. */
export function SubAgentStatusGlyph({
  mode,
  status,
  size
}: {
  mode: ThemeMode;
  status: SubAgentBlockStatus;
  size: number;
}): JSX.Element {
  const tint = subAgentStatusTint(status, mode);
  if (status === "running") {
    return (
      <span
        aria-hidden="true"
        className="cx-sonar"
        data-glyph="sonar"
        style={{ width: size, height: size, flexShrink: 0, color: tint }}
      >
        <span className="cx-sonar-core" />
      </span>
    );
  }
  const glyph = status === "failed" ? "x" : status === "interrupted" ? "stop" : "check";
  return (
    <span
      aria-hidden="true"
      data-glyph={glyph}
      style={{
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: "50%",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        color: withAlpha(tint, 0.9),
        background: withAlpha(tint, 0.14)
      }}
    >
      <PhosphorGlyph id={glyph} size={Math.round(size * 0.52)} />
    </span>
  );
}

/** Re-renders once a second while `active` (live run time). */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
}
