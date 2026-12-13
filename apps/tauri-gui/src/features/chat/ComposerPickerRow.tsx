/**
 * One composer picker row — Swift `ComposerPickerRow` / tools / skills / MCP
 * row chrome: 18pt icon column (check-circle when on), 13pt medium title,
 * 11pt muted subtitle, 6×8 padding, 8pt radius, accent 0.08 fill when on.
 */

import { CheckBadge } from "../../ui/primitives/CheckBadge.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import type { JSX, ReactNode } from "react";
import {
  fontStacks,
  paletteFor,
  withAlpha,
  type ThemeMode,
  radii,
  iconSizes,
  lineHeights,
  roleStyle,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";

export interface ComposerPickerRowProps {
  mode: ThemeMode;
  selected: boolean;
  /** Glyph shown when not selected. */
  glyph: string;
  title: string;
  subtitle?: string | undefined;
  /** Clamp the subtitle (Swift `lineLimit`). Omitted = wrap freely. */
  subtitleLines?: number;
  /** The model id under a readable title (monospace); the facts line is the last, quietest line. */
  idLine?: string | undefined;
  factsLine?: string | undefined;
  /** Optional element between icon and text (MCP status dot). */
  leading?: ReactNode;
  role?: "menuitem" | "menuitemcheckbox" | "menuitemradio" | "option";
  ariaLabel?: string | undefined;
  /** Shown but not selectable (a paused model). */
  disabled?: boolean;
  onSelect: () => void;
}

export function ComposerPickerRow({
  mode,
  selected,
  glyph,
  title,
  subtitle,
  subtitleLines,
  idLine,
  factsLine,
  leading,
  role = "menuitemcheckbox",
  ariaLabel,
  disabled = false,
  onSelect
}: ComposerPickerRowProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <button
      type="button"
      role={role}
      aria-label={ariaLabel}
      aria-checked={role === "option" || role === "menuitem" ? undefined : selected}
      aria-selected={role === "option" ? selected : undefined}
      data-popover-item=""
      disabled={disabled}
      onClick={onSelect}
      className="cx-picker-row"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        width: "100%",
        padding: "6px 8px",
        borderRadius: radii.row,
        background: selected ? withAlpha(palette.accent, 0.08) : "transparent",
        color: palette.ink,
        textAlign: "start",
        opacity: disabled ? 0.55 : 1
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 18,
          display: "inline-flex",
          justifyContent: "center",
          flexShrink: 0,
          color: palette.inkMuted
        }}
      >
        {selected ? (
          <CheckBadge mode={mode} />
        ) : (
          <PhosphorGlyph id={glyph} size={iconSizes.title} />
        )}
      </span>
      {leading}
      <span style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0, flex: 1 }}>
        <span
          style={{
            display: "flex",
            alignItems: "baseline",
            gap: 6,
            minWidth: 0,
            ...roleStyle("label"),
            fontFamily: fontStacks.chrome,
            color: palette.ink
          }}
        >
          <span
            style={{
              minWidth: 0,
              overflowWrap: "anywhere"
            }}
          >
            {title}
          </span>
        </span>
        {idLine ? (
          <span
            style={{
              ...sizeStyle("monoCaption"),
              fontFamily: fontStacks.mono,
              color: palette.inkMuted,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap"
            }}
          >
            {idLine}
          </span>
        ) : null}
        {subtitle ? (
          <span
            style={{
              ...sizeStyle("caption"),
              lineHeight: lineHeights.badge,
              color: palette.inkMuted,
              ...(subtitleLines
                ? {
                    overflow: "hidden",
                    display: "-webkit-box",
                    WebkitLineClamp: subtitleLines,
                    WebkitBoxOrient: "vertical" as const
                  }
                : {})
            }}
          >
            {subtitle}
          </span>
        ) : null}
        {factsLine ? (
          <span
            style={{
              ...sizeStyle("caption"),
              lineHeight: lineHeights.badge,
              color: palette.inkMuted,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis"
            }}
          >
            {factsLine}
          </span>
        ) : null}
      </span>
    </button>
  );
}

export function ComposerPickerList({ children }: { children: ReactNode }): JSX.Element {
  return <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>{children}</div>;
}

/** Scrolling region capped at Swift's 280pt `maxHeight`. */
export function ComposerPickerScroll({ children }: { children: ReactNode }): JSX.Element {
  return (
    <div style={{ maxHeight: 280, overflowY: "auto", margin: "0 -4px", padding: "0 4px" }}>
      <ComposerPickerList>{children}</ComposerPickerList>
    </div>
  );
}

export function ComposerPickerEmpty({
  mode,
  message
}: {
  mode: ThemeMode;
  message: string;
}): JSX.Element {
  return <EmptyState compact mode={mode} text={message} />;
}
