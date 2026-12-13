/**
 * The font size as − N +: the selection bar and the page panel's element fields share it. The
 * number field keeps what is typed: only a size in range reaches the page, so clearing the field or
 * typing "2" on the way to "24" never shrinks the text; leaving the field shows the size in force.
 */

import { useState, type CSSProperties, type JSX } from "react";
import type { DesignEdit } from "../../app/use-design-edit.js";
import { FONT_SIZE_RANGE, designTokenNumber, fontSizeFromText } from "../../domain/design-edit.js";
import { uiText } from "../../i18n/ui-text.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { paletteFor, radii, sizeStyle, tileSizes, type ThemeMode } from "../../ui/theme/tokens.js";

/**
 * Width of the size field.
 * @provenance design
 */
const SIZE_FIELD_WIDTH = 52;

/** The size the element has now (a draft first), in px; a missing size reads as the browser's 16. */
export function currentFontSize(edit: Pick<DesignEdit, "styleValue">): number {
  return designTokenNumber(edit.styleValue("font-size") || "16px").number;
}

function SizeInput(props: {
  value: number;
  style: CSSProperties;
  onChange: (px: number) => void;
}): JSX.Element {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <input
      type="number"
      aria-label={uiText("design.edit.fontSize")}
      min={FONT_SIZE_RANGE.min}
      max={FONT_SIZE_RANGE.max}
      value={typed ?? props.value}
      onChange={(event) => {
        setTyped(event.target.value);
        const px = fontSizeFromText(event.target.value);
        if (px !== null) props.onChange(px);
      }}
      onBlur={() => setTyped(null)}
      style={props.style}
    />
  );
}

export function DesignSizeStepper(props: {
  mode: ThemeMode;
  edit: Pick<DesignEdit, "styleValue" | "setStyle">;
}): JSX.Element {
  const { mode, edit } = props;
  const palette = paletteFor(mode);
  const size = currentFontSize(edit);
  const stepSize = (by: number): void => {
    const next = Math.round(size) + by;
    if (next >= FONT_SIZE_RANGE.min && next <= FONT_SIZE_RANGE.max) {
      edit.setStyle("font-size", `${next}px`);
    }
  };
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
      <ToolbarButton
        mode={mode}
        size={tileSizes.sm}
        glyph="minus"
        label={uiText("design.edit.sizeLess")}
        onClick={() => stepSize(-1)}
      />
      <SizeInput
        value={size}
        onChange={(px) => edit.setStyle("font-size", `${px}px`)}
        style={{
          boxSizing: "border-box",
          width: SIZE_FIELD_WIDTH,
          borderRadius: radii.textField,
          border: `1px solid ${palette.borderSoft}`,
          background: palette.panelBackground,
          color: palette.ink,
          font: "inherit",
          ...sizeStyle("caption"),
          padding: "4px 6px"
        }}
      />
      <ToolbarButton
        mode={mode}
        size={tileSizes.sm}
        glyph="plus"
        label={uiText("design.edit.sizeMore")}
        onClick={() => stepSize(1)}
      />
    </span>
  );
}
