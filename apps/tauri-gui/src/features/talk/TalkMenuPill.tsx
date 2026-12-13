/** A menu pill in the style of the composer's model chip, so the pills of the talk footer read as one line. Swift `TalkMenu`. */

import type { JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { PopupMenuButton, type PopupMenuOption } from "../../ui/primitives/PopupMenuButton.js";
import {
  controlSizes,
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  type ThemeMode
} from "../../ui/theme/tokens.js";

export interface TalkMenuPillProps {
  mode: ThemeMode;
  /** Accessible name and tooltip: what the pill chooses. */
  label: string;
  glyph: string;
  value: string;
  options: ReadonlyArray<PopupMenuOption<string>>;
  onSelect: (value: string) => void;
}

export function TalkMenuPill({
  mode,
  label,
  glyph,
  value,
  options,
  onSelect
}: TalkMenuPillProps): JSX.Element {
  const palette = paletteFor(mode);
  const selected = options.find((option) => option.value === value)?.label ?? "";
  return (
    <PopupMenuButton
      mode={mode}
      variant="plain"
      ariaLabel={`${label}: ${selected}`}
      title={label}
      options={options}
      value={value}
      onSelect={onSelect}
      trigger={
        <span
          className="cx-talk-pill"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            height: controlSizes.regularIcon,
            padding: "0 8px",
            borderRadius: radii.control,
            color: palette.inkSecondary,
            ...sizeStyle("caption", "semibold")
          }}
        >
          <span aria-hidden="true" style={{ display: "inline-flex", color: palette.inkMuted }}>
            <PhosphorGlyph id={glyph} size={iconSizes.inline} />
          </span>
          <span
            style={{
              whiteSpace: "nowrap",
              maxWidth: 220,
              overflow: "hidden",
              textOverflow: "ellipsis"
            }}
          >
            {selected}
          </span>
          <span aria-hidden="true" style={{ display: "inline-flex", color: palette.inkMuted }}>
            <PhosphorGlyph id="caret-up-down" size={iconSizes.chevron} />
          </span>
        </span>
      }
    />
  );
}
