/** A standing fact of the session as a quiet caption; a warning only when something failed. Swift `TalkNote`. */

import type { JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { iconSizes, paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";

export interface TalkNoteProps {
  mode: ThemeMode;
  glyph: string;
  text: string;
  warning?: boolean;
}

export function TalkNote({ mode, glyph, text, warning = false }: TalkNoteProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      className="cx-row-in"
      role={warning ? "alert" : undefined}
      style={{
        display: "inline-flex",
        alignItems: "baseline",
        justifyContent: "center",
        gap: 6,
        textAlign: "center",
        ...sizeStyle("caption"),
        color: warning ? palette.warning : palette.inkMuted
      }}
    >
      <span aria-hidden="true" style={{ display: "inline-flex", alignSelf: "center" }}>
        <PhosphorGlyph id={glyph} size={iconSizes.inline} />
      </span>
      <span>{text}</span>
    </div>
  );
}
