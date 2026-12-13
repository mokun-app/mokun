/**
 * A 32 px icon control of the composer bar ("+", dictation): clear at rest,
 * a muted well while its menu is open. Size and the 44 px touch target live in
 * `composer.css` (`.cx-bar-btn`).
 */

import type { JSX, ReactNode } from "react";
import { paletteFor, type ThemeMode, iconSizes } from "../../ui/theme/tokens.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";

export interface ComposerBarButtonProps {
  mode: ThemeMode;
  glyph: string;
  /** Tooltip. */
  help: string;
  /** Accessible name when it must stay stable across states (defaults to `help`). */
  label?: string | undefined;
  onClick?: (() => void) | undefined;
  expanded?: boolean | undefined;
  disabled?: boolean | undefined;
  /** Marks the control a popover returns focus to. */
  popoverTrigger?: boolean | undefined;
  /** Corner marker (live activity). */
  marker?: ReactNode;
}

export function ComposerBarButton({
  mode,
  glyph,
  help,
  label,
  onClick,
  expanded,
  disabled,
  popoverTrigger = false,
  marker
}: ComposerBarButtonProps): JSX.Element {
  const palette = paletteFor(mode);
  const isDisabled = disabled ?? !onClick;
  return (
    <button
      type="button"
      aria-label={label ?? help}
      aria-expanded={expanded}
      title={help}
      disabled={isDisabled}
      onClick={onClick}
      data-popover-trigger={popoverTrigger ? "" : undefined}
      className="cx-composer-ctl cx-bar-btn"
      style={{
        position: "relative",
        color: expanded ? palette.ink : palette.inkSecondary,
        background: expanded ? palette.panelMuted : "transparent",
        border: "none"
      }}
    >
      <PhosphorGlyph id={glyph} size={iconSizes.toolbar} />
      {marker}
    </button>
  );
}
