/**
 * The options of the composer ask-user card (Swift `UserInputOptionList`): one
 * full-width row each in a bounded, scrolling column. A pick-one row answers on
 * click; a multi-select row is a checkbox that only toggles.
 */

import type { JSX } from "react";
import type { PendingUserInputOption } from "../../application/interaction-store.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  iconSizes,
  opacity,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export interface UserInputOptionListProps {
  mode: ThemeMode;
  options: readonly PendingUserInputOption[];
  multi: boolean;
  selected: ReadonlySet<string>;
  busy: boolean;
  onChoose: (option: PendingUserInputOption) => void;
  onToggle: (id: string) => void;
}

export function UserInputOptionList({
  mode,
  options,
  multi,
  selected,
  busy,
  onChoose,
  onToggle
}: UserInputOptionListProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <ul
      aria-label={uiText("interactions.userInput.options")}
      style={{
        listStyle: "none",
        margin: 0,
        padding: 0,
        display: "flex",
        flexDirection: "column",
        gap: 6,
        maxHeight: "min(34vh, 240px)",
        overflowY: "auto"
      }}
    >
      {options.map((option) => {
        const checked = selected.has(option.id);
        return (
          <li key={option.id}>
            <button
              type="button"
              className="cx-press"
              role={multi ? "checkbox" : undefined}
              aria-checked={multi ? checked : undefined}
              disabled={busy}
              onClick={() => (multi ? onToggle(option.id) : onChoose(option))}
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: 8,
                width: "100%",
                boxSizing: "border-box",
                textAlign: "start",
                padding: "8px 12px",
                borderRadius: radii.control,
                border: `1px solid ${checked ? palette.accentFill : withAlpha(palette.borderSoft, 0.85)}`,
                background: checked
                  ? withAlpha(palette.accentFill, opacity.tint)
                  : withAlpha(palette.panelMuted, 0.88),
                color: palette.ink,
                opacity: busy ? 0.55 : 1
              }}
            >
              {multi ? (
                <span
                  aria-hidden="true"
                  style={{ color: checked ? palette.accent : palette.inkMuted, paddingTop: 1 }}
                >
                  <PhosphorGlyph
                    id={checked ? "check-square" : "square"}
                    size={iconSizes.control}
                  />
                </span>
              ) : null}
              <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                <span style={{ ...sizeStyle("label", "semibold") }}>{option.label}</span>
                {option.description ? (
                  <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
                    {option.description}
                  </span>
                ) : null}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
