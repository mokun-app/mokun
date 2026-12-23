/** Engines of other makers that are quicker on this computer's graphics card. */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { iconSizes, paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import type { LocalModels } from "../local-models/use-local-models.js";
import { SettingsAccentLink } from "../settings/settings-controls.js";

export function FasterEngineNotice({
  mode,
  local
}: {
  mode: ThemeMode;
  local: LocalModels;
}): JSX.Element | null {
  const hint = local.library?.faster;
  if (!hint?.card) return null;
  const palette = paletteFor(mode);
  return (
    <div
      role="status"
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 8,
        paddingInlineStart: 4,
        ...sizeStyle("bodySmall"),
        color: palette.inkSecondary
      }}
    >
      <span
        aria-hidden="true"
        style={{ display: "inline-flex", paddingTop: 2, color: palette.inkMuted }}
      >
        <PhosphorGlyph id="lightning" size={iconSizes.inline} />
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        {uiText("localModels.faster.detail", { card: hint.card })}
        <span style={{ display: "flex", flexWrap: "wrap", columnGap: 16 }}>
          {hint.engines.map(({ id, name, url }) => (
            <SettingsAccentLink
              key={id}
              mode={mode}
              label={uiText("localModels.faster.about", { engine: name })}
              onClick={() => void local.actions.openPage(url)}
            />
          ))}
        </span>
      </div>
      <ToolbarButton
        mode={mode}
        label={uiText("localModels.faster.notNow")}
        glyph="x"
        onClick={() => local.hideEngines(hint.engines.map(({ id }) => id))}
      />
    </div>
  );
}
