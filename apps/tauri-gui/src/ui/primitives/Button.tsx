/**
 * Button with the client's three variants. One owner for the action-button
 * look (welcome/settings/dialogs) instead of per-section inline styles.
 */

import type { ButtonHTMLAttributes, CSSProperties, JSX } from "react";
import { buttonSpec } from "../theme/button-spec.js";
import {
  buttonStateOpacity,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  accentSurface,
  lineHeights,
  sizeStyle
} from "../theme/tokens.js";

/**
 * `primary` = Swift `MokunPrimaryButtonStyle` (accent fill, onAccent label,
 * white 0.12 stroke, accent 0.16 glow; the gradient flips while pressed, fill
 * 0.4 and label 0.75 disabled). `secondary` = `MokunSecondaryButtonStyle`
 * (chromeRaised 0.9 -> 0.55 pressed, borderSoft 0.9 stroke, inkSecondary
 * label). `danger` = `MokunDangerIconButtonStyle` colors on a text button; with
 * `iconOnly` it is that style's geometry too (28 px, row radius).
 * Every text variant sets its label in 13 semibold. Pressed/disabled states
 * come from the CSS state plane (`.cx-btn-*` in globals.css); side padding
 * comes from the size (`buttonSpec.sizes`), height overrides go via
 * `style`. Every regular variant shares the secondary height, so a primary
 * action never stands taller than the buttons beside it.
 */
export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

/**
 * The sizes of a button: one step of `controlHeightScale` each (Swift
 * `MokunButtonSize`). A call site names a step and never sets a height or a
 * padding of its own, so buttons of one step are one size whatever their variant.
 * - `mini` / `compact`: actions inside rows, cards and banners (toolbar
 *   radius, glyph + label inline).
 * - `medium`: 32 px.
 * - `regular` (default): the one text-button height.
 * - `large`: a primary action of a form or dialog.
 * - `hero`: the call to action of a welcome or ready screen.
 */
export type ButtonSize = "mini" | "compact" | "medium" | "regular" | "large" | "hero";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  mode: ThemeMode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** A square, glyph-only button: as wide as its step is tall. */
  iconOnly?: boolean;
}

const INLINE_ACTION = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  whiteSpace: "nowrap"
} as const;

const STEPS: Record<Exclude<ButtonSize, "regular">, CSSProperties> = {
  mini: { ...INLINE_ACTION, minHeight: buttonSpec.sizes.mini.height },
  compact: { ...INLINE_ACTION, minHeight: buttonSpec.sizes.compact.height },
  medium: { minHeight: buttonSpec.sizes.medium.height },
  large: { minHeight: buttonSpec.sizes.large.height },
  hero: { minHeight: buttonSpec.sizes.hero.height, ...sizeStyle("body") }
};

function stepHeight(size: ButtonSize): number {
  return buttonSpec.sizes[size].height;
}

const STATE_CLASS: Record<ButtonVariant, string> = {
  primary: "cx-btn-primary",
  secondary: "cx-btn-secondary",
  danger: "cx-btn-danger-icon",
  ghost: "cx-press"
};

export function Button({
  mode,
  variant = "secondary",
  size: sizeProp,
  iconOnly = false,
  type = "button",
  style,
  ...rest
}: ButtonProps): JSX.Element {
  const palette = paletteFor(mode);
  const states = buttonStateOpacity;
  // `MokunDangerIconButtonStyle`: a 28 px square on the row radius.
  const dangerIcon = variant === "danger" && iconOnly;
  const size = sizeProp ?? (dangerIcon ? "compact" : "regular");
  const base = {
    // Every variant centers glyph and label on one line (not only secondary).
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: buttonSpec.text.gap,
    lineHeight: lineHeights.caption,
    borderRadius: dangerIcon ? radii.row : radii.control,
    ...sizeStyle("label", "semibold"),
    fontFamily: "inherit"
  };
  const byVariant =
    variant === "primary"
      ? {
          minHeight: buttonSpec.sizes.regular.height,
          border: "none",
          ...accentSurface(palette),
          color: palette.onAccent
        }
      : variant === "danger"
        ? {
            minHeight: buttonSpec.sizes.regular.height,
            border: `1px solid ${withAlpha(palette.danger, states.dangerIcon.stroke)}`,
            background: withAlpha(palette.dangerSoft, states.dangerIcon.fill),
            color: withAlpha(palette.danger, states.dangerIcon.label)
          }
        : variant === "ghost"
          ? {
              minHeight: buttonSpec.sizes.regular.height,
              border: "1px solid transparent",
              background: "transparent",
              color: palette.inkMuted
            }
          : {
              minHeight: buttonSpec.sizes.regular.height,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              lineHeight: lineHeights.caption,
              border: `1px solid ${withAlpha(palette.borderSoft, states.secondary.stroke)}`,
              background: withAlpha(palette.chromeRaised, states.secondary.fill),
              color: palette.inkSecondary,
              whiteSpace: "nowrap" as const,
              opacity: rest.disabled ? states.secondary.disabled : 1
            };
  const className = [STATE_CLASS[variant], rest.className].filter(Boolean).join(" ");
  return (
    <button
      type={type}
      {...rest}
      className={className}
      style={{
        ...base,
        ...byVariant,
        ...(size === "regular" ? null : STEPS[size]),
        ...(dangerIcon ? { borderRadius: radii.row } : null),
        padding: `0 ${buttonSpec.sizes[size].paddingX}px`,
        ...(iconOnly
          ? {
              width: stepHeight(size),
              padding: 0,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center"
            }
          : null),
        ...style
      }}
    />
  );
}
