/** The header band of a diff hunk, with its way back where the hunk can be discarded. */

import type { JSX } from "react";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { opacity, paletteFor, weights, withAlpha, type ThemeMode } from "../../ui/theme/tokens.js";

/** A hunk's own way back, drawn in its header. */
export interface HunkDiscard {
  label: string;
  run: () => void;
}

export function DiffHunkHeader({
  mode,
  text,
  discard
}: {
  mode: ThemeMode;
  text: string;
  discard?: HunkDiscard | undefined;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "6px 8px",
        background: withAlpha(palette.panelMuted, opacity.dimmed),
        color: withAlpha(palette.accent, opacity.nearSolid),
        fontWeight: weights.medium,
        overflowWrap: "anywhere"
      }}
    >
      <span style={{ flex: 1, minWidth: 0 }}>{text}</span>
      {discard ? (
        <ToolbarButton
          mode={mode}
          label={discard.label}
          glyph="arrow-u-up-left"
          onClick={discard.run}
        />
      ) : null}
    </div>
  );
}
