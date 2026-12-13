/** The picker's instruction ("Click an element…") while element or area picking runs. */

import type { JSX } from "react";
import {
  layers,
  paletteFor,
  radii,
  sizeStyle,
  weights,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";

export function BrowserPickHint({ mode, text }: { mode: ThemeMode; text: string }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      role="status"
      className="cx-fade-in"
      style={{
        position: "absolute",
        left: "50%",
        bottom: 12,
        transform: "translateX(-50%)",
        maxWidth: "calc(100% - 32px)",
        padding: "4px 10px",
        borderRadius: radii.cluster,
        background: withAlpha(palette.panelBackground, 0.94),
        border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
        color: palette.inkSecondary,
        ...sizeStyle("caption"),
        fontWeight: weights.semibold,
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
        pointerEvents: "none",
        zIndex: layers.raised
      }}
    >
      {text}
    </div>
  );
}
