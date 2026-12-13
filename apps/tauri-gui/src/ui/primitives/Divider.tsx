/**
 * The one horizontal line of panels, pages and dialogs — Swift `MokunDivider`.
 * `hairline` separates rows inside a region; `section` separates regions (a header from
 * its body). Both are the `borderSoft` stroke at a named alpha (`dividerAlpha`).
 */

import type { CSSProperties, JSX } from "react";
import {
  dividerAlpha,
  paletteFor,
  withAlpha,
  type DividerStrength,
  type ThemeMode
} from "../theme/tokens.js";

export function Divider({
  mode,
  strength = "hairline",
  style
}: {
  mode: ThemeMode;
  strength?: DividerStrength;
  /** Layout only (margin); the line itself is not restyled. */
  style?: Pick<
    CSSProperties,
    "margin" | "marginTop" | "marginBottom" | "marginBlock" | "marginInlineStart"
  >;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      aria-hidden="true"
      style={{
        height: 1,
        flexShrink: 0,
        background: withAlpha(palette.borderSoft, dividerAlpha[strength]),
        ...style
      }}
    />
  );
}
