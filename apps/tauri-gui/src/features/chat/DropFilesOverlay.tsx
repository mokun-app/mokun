/** The dashed "drop files" cue over a chat while a file drag is over it. */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  layers,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";

export function DropFilesOverlay({ mode }: { mode: ThemeMode }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      role="status"
      aria-label={uiText("chat.view.dropFiles")}
      style={{
        position: "absolute",
        inset: 8,
        zIndex: layers.sticky,
        pointerEvents: "none",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: radii.control,
        border: `2px dashed ${withAlpha(palette.accentFill, 0.7)}`,
        background: withAlpha(palette.accent, 0.08),
        color: palette.accent,
        ...sizeStyle("bodySmall", "semibold")
      }}
    >
      <PhosphorGlyph id="paperclip" size={iconSizes.title} />
      <span style={{ marginLeft: 6 }}>{uiText("chat.view.dropFiles")}</span>
    </div>
  );
}
