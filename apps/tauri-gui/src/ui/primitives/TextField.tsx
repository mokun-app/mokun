/**
 * The one text field, text area and search field. Swift `mokunTextFieldChrome`
 * (`App/MokunFonts.swift`): chromeRaised near-solid fill, borderSoft hairline,
 * `radii.textField`, 10 px inset, heights 28 / 32 / 40 by size. Focus warms the
 * stroke through the global `:focus-visible` field rule (globals.css), the
 * search field through `.cx-search-field:focus-within`.
 */

import type {
  CSSProperties,
  InputHTMLAttributes,
  JSX,
  ReactNode,
  Ref,
  TextareaHTMLAttributes
} from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../icons/PhosphorGlyph.js";
import { fieldHeights } from "../theme/field-heights.js";
import { modalSidebarMetrics } from "../theme/modal-sidebar-metrics.js";
import {
  fontStacks,
  paletteFor,
  radii,
  typeScale,
  withAlpha,
  type ThemeMode,
  iconSizes
} from "../theme/tokens.js";

export type FieldSize = keyof typeof fieldHeights;

interface FieldChrome {
  mode: ThemeMode;
  /** Swift control height: compact 28, regular 32 (default), large 40. */
  size?: FieldSize | undefined;
  /** Fill the container's width. */
  fluid?: boolean | undefined;
  /** Code-like content (paths, ids, commands). */
  mono?: boolean | undefined;
}

interface FieldChromeOptions extends Omit<FieldChrome, "mode"> {
  multiline?: boolean | undefined;
}

/** The field look as inline style; also the frame of the search field. */
export function fieldChromeStyle(
  mode: ThemeMode,
  { size = "regular", fluid = false, mono = false, multiline = false }: FieldChromeOptions = {}
): CSSProperties {
  const palette = paletteFor(mode);
  return {
    boxSizing: "border-box",
    ...(fluid ? { width: "100%" } : null),
    minWidth: 0,
    ...(multiline
      ? { minHeight: fieldHeights[size], padding: "6px 10px", resize: "vertical", lineHeight: 1.45 }
      : { height: fieldHeights[size], padding: "0 10px" }),
    borderRadius: radii.textField,
    border: `1px solid ${withAlpha(palette.borderSoft, 0.82)}`,
    background: withAlpha(palette.chromeRaised, 0.84),
    color: palette.ink,
    fontFamily: mono ? fontStacks.mono : fontStacks.chrome,
    fontSize:
      size === "large" || size === "settings" || size === "navigation"
        ? typeScale.body
        : typeScale.bodySmall
  };
}

export type TextFieldProps = FieldChrome &
  Omit<InputHTMLAttributes<HTMLInputElement>, "size" | "type"> & {
    type?: "text" | "password" | "url" | "email" | "tel";
    ref?: Ref<HTMLInputElement>;
  };

export function TextField({
  mode,
  size,
  fluid,
  mono,
  type = "text",
  style,
  ...rest
}: TextFieldProps): JSX.Element {
  return (
    <input
      type={type}
      {...rest}
      style={{ ...fieldChromeStyle(mode, { size, fluid, mono }), ...style }}
    />
  );
}

export type TextAreaProps = FieldChrome &
  TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement> };

export function TextArea({ mode, size, fluid, mono, style, ...rest }: TextAreaProps): JSX.Element {
  return (
    <textarea
      {...rest}
      style={{ ...fieldChromeStyle(mode, { size, fluid, mono, multiline: true }), ...style }}
    />
  );
}

export type SearchFieldProps = FieldChrome &
  Omit<InputHTMLAttributes<HTMLInputElement>, "size" | "type" | "style"> & {
    ref?: Ref<HTMLInputElement>;
    /** Shown as a trailing clear button while the field has text. */
    onClear?: () => void;
    clearLabel?: string;
    /** Status beside the clear button (a spinner). */
    trailing?: ReactNode;
    /** Lands on the frame (width, margin); the input itself is chromeless. */
    style?: CSSProperties;
  };

/** On top of a navigation column: a flat fill at the rows' height, its glyph and text on the rows' edges. */
function navigationSearchStyle(mode: ThemeMode): CSSProperties {
  return {
    // The transparent border turns into the focus stroke; it counts into the inset.
    padding: `0 ${modalSidebarMetrics.rowInset - 1}px`,
    gap: modalSidebarMetrics.iconGap,
    border: "1px solid transparent",
    background: paletteFor(mode).chromeFill
  };
}

export function SearchField({
  mode,
  size = "regular",
  fluid,
  mono,
  onClear,
  clearLabel = uiText("nav.sessionList.clearSearch"),
  trailing,
  style,
  ref,
  ...rest
}: SearchFieldProps): JSX.Element {
  const palette = paletteFor(mode);
  const hasText = typeof rest.value === "string" && rest.value.length > 0;
  return (
    <div
      className="cx-search-field"
      style={{
        ...fieldChromeStyle(mode, { size, fluid, mono }),
        display: "flex",
        alignItems: "center",
        gap: 6,
        ...(size === "navigation" ? navigationSearchStyle(mode) : null),
        ...style
      }}
    >
      <span
        aria-hidden="true"
        style={{
          display: "inline-flex",
          justifyContent: "center",
          color: palette.inkMuted,
          ...(size === "navigation" ? { width: modalSidebarMetrics.iconColumn } : null)
        }}
      >
        <PhosphorGlyph id="magnifying-glass" size={size === "compact" ? 12 : 14} />
      </span>
      <input
        ref={ref}
        // A text input, not type="search": the native search input clears itself on Escape.
        type="text"
        role="searchbox"
        {...rest}
        style={{
          flex: 1,
          minWidth: 0,
          height: "100%",
          border: "none",
          background: "transparent",
          padding: 0,
          color: "inherit",
          font: "inherit"
        }}
      />
      {trailing}
      {onClear && hasText ? (
        <button
          type="button"
          aria-label={clearLabel}
          onClick={onClear}
          style={{
            display: "inline-flex",
            flexShrink: 0,
            color: withAlpha(palette.inkMuted, 0.58)
          }}
        >
          <PhosphorGlyph id="x-circle" size={iconSizes.control} />
        </button>
      ) : null}
    </div>
  );
}
