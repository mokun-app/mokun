/** Swift `DiffStatBadges`: `+12 −4` in success / danger, tabular digits. */

import type { JSX } from "react";
import { paletteFor, withAlpha, type ThemeMode } from "../../ui/theme/tokens.js";

export function StepDiffBadges({
  mode,
  additions,
  deletions
}: {
  mode: ThemeMode;
  additions: number;
  deletions: number;
}): JSX.Element | null {
  if (additions <= 0 && deletions <= 0) return null;
  const palette = paletteFor(mode);
  return (
    <span
      data-role="diff-badges"
      style={{
        flexShrink: 0,
        fontVariantNumeric: "tabular-nums",
        display: "inline-flex",
        gap: 4
      }}
    >
      {additions > 0 ? (
        <span style={{ color: withAlpha(palette.success, 0.92) }}>
          +{additions.toLocaleString()}
        </span>
      ) : null}
      {deletions > 0 ? (
        <span style={{ color: withAlpha(palette.danger, 0.9) }}>−{deletions.toLocaleString()}</span>
      ) : null}
    </span>
  );
}
