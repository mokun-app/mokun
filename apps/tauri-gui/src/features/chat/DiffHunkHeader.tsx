/** The header band of a diff hunk, with what can be done with it: take it back, or choose it for a commit. */

import type { JSX } from "react";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  fontStacks,
  opacity,
  paletteFor,
  weights,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";

export type HunkControl =
  /** The hunk's own way back. */
  | { kind: "discard"; label: string; run: () => void }
  /** Whether the hunk goes along; `note` says what is special about it. */
  | { kind: "choice"; label: string; note: string | null; chosen: boolean; toggle: () => void };

export function DiffHunkHeader({
  mode,
  text,
  control
}: {
  mode: ThemeMode;
  text: string;
  control?: HunkControl | undefined;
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
      {control?.kind === "choice" ? (
        <input
          type="checkbox"
          className="cx-checkbox"
          aria-label={control.label}
          checked={control.chosen}
          onChange={control.toggle}
        />
      ) : null}
      <span style={{ flex: 1, minWidth: 0 }}>{text}</span>
      {control?.kind === "choice" && control.note ? (
        <span
          style={{
            color: palette.inkMuted,
            fontFamily: fontStacks.chrome,
            fontWeight: weights.regular
          }}
        >
          {control.note}
        </span>
      ) : null}
      {control?.kind === "discard" ? (
        <ToolbarButton
          mode={mode}
          label={control.label}
          glyph="arrow-u-up-left"
          onClick={control.run}
        />
      ) : null}
    </div>
  );
}
