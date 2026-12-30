/** The review shows an older answer's changes: says so, with the way to the newest. */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { linkButtonStyle } from "./TurnFilesChangedParts.js";

export function EarlierNotice({
  mode,
  onShowLatest
}: {
  mode: ThemeMode;
  onShowLatest: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 8,
        padding: "0 16px 10px",
        flexShrink: 0,
        ...sizeStyle("caption"),
        color: palette.inkMuted
      }}
    >
      <span>{uiText("changesReview.fromEarlier")}</span>
      <button
        type="button"
        className="cx-chrome-btn"
        onClick={onShowLatest}
        style={linkButtonStyle(palette.accent)}
      >
        {uiText("changesReview.showLatest")}
      </button>
    </div>
  );
}
