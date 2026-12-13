/**
 * A small choice chip of the Design tab (templates of a type, files sent with
 * the brief). Selected chips take the accent; a removable chip shows a small
 * × on its corner while hovered or focused, like a removable token.
 */

import { useState, type JSX, type ReactNode } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { chipStyle } from "../../ui/primitives/Chip.js";
import {
  paletteFor,
  radii,
  type ThemeMode,
  motion,
  iconSizes,
  weights
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export function DesignChoiceChip(props: {
  mode: ThemeMode;
  selected: boolean;
  title?: string;
  /** `radio` inside a radiogroup (default); `none` for a plain token such as a picked file. */
  role?: "radio" | "none";
  /** Absent: a plain token (not a button) — only its remove button acts. */
  onClick?: () => void;
  onRemove?: () => void;
  removeLabel?: string;
  children: ReactNode;
}): JSX.Element {
  const [hovered, setHovered] = useState(false);
  const radio = props.role !== "none";
  const look = {
    ...chipStyle(props.mode, { selected: props.selected }),
    fontWeight: weights.semibold
  };
  const chip = props.onClick ? (
    <button
      type="button"
      {...(radio ? { role: "radio", "aria-checked": props.selected } : {})}
      title={props.title}
      className="cx-press"
      onClick={props.onClick}
      style={look}
    >
      {props.children}
    </button>
  ) : (
    <span title={props.title} style={look}>
      {props.children}
    </span>
  );
  if (!props.onRemove) return chip;
  return (
    <span
      style={{ position: "relative", display: "inline-flex" }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
    >
      {chip}
      <RemoveBadge
        mode={props.mode}
        label={props.removeLabel ?? uiText("design.chip.remove")}
        visible={hovered}
        onRemove={props.onRemove}
      />
    </span>
  );
}

/** The × on a removable chip or card's corner, half outside it; a 24 px target. */
export function RemoveBadge(props: {
  mode: ThemeMode;
  label: string;
  visible: boolean;
  onRemove: () => void;
  /** Another action on the same corner: its glyph, and how far it sits left of the × (px). */
  glyph?: string;
  offset?: number;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <button
      type="button"
      aria-label={props.label}
      title={props.label}
      onClick={(event) => {
        event.stopPropagation();
        props.onRemove();
      }}
      style={{
        position: "absolute",
        top: -10,
        insetInlineEnd: -10 + (props.offset ?? 0),
        width: 24,
        height: 24,
        padding: 0,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: radii.pill,
        border: `1px solid ${palette.borderSoft}`,
        background: palette.panelBackground,
        color: palette.inkSecondary,
        cursor: "default",
        opacity: props.visible ? 1 : 0,
        pointerEvents: props.visible ? "auto" : "none",
        transition: `opacity ${motion.quick}`
      }}
    >
      <PhosphorGlyph id={props.glyph ?? "x"} size={iconSizes.tiny} />
    </button>
  );
}
