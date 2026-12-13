/** One of the talk footer's round buttons (mute, type instead): a toolbar button on a muted disc. Swift `TalkDock.roundButton`. */

import type { JSX } from "react";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { iconSizes, paletteFor, radii, type ThemeMode } from "../../ui/theme/tokens.js";

/** The disc's diameter. @provenance design */
const ROUND_BUTTON = 52;

export function TalkRoundButton({
  mode,
  glyph,
  label,
  pressed = false,
  onClick
}: {
  mode: ThemeMode;
  glyph: string;
  label: string;
  pressed?: boolean;
  onClick: () => void;
}): JSX.Element {
  return (
    <ToolbarButton
      mode={mode}
      label={label}
      glyph={glyph}
      glyphSize={iconSizes.large}
      size={ROUND_BUTTON}
      pressed={pressed}
      onClick={onClick}
      style={{ borderRadius: radii.pill, background: paletteFor(mode).panelMuted }}
    />
  );
}
