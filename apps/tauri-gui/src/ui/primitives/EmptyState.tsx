/**
 * The one empty / loading / error state — Swift `MokunEmptyState` at
 * `.panel` scale (`App/MokunControls.swift`): centered prominent glyph
 * (inkMuted 0.82), 12 px semibold title, 11 px muted text, 8 px spacing,
 * 18 px inset. Glyph and title are optional, so a bare "No results" line and
 * a full inspector empty state share one owner; an optional `action` carries
 * the next step of an error state.
 * (The hero welcome card stays in `ChatEmptyState` — different component.)
 */

import type { JSX, ReactNode } from "react";
import {
  paletteFor,
  type ThemeMode,
  lineHeights,
  iconSizes,
  sizeStyle,
  roleStyle
} from "../theme/tokens.js";
import { PhosphorGlyph } from "../icons/PhosphorGlyph.js";

export interface EmptyStateProps {
  mode: ThemeMode;
  glyph?: string;
  title?: string;
  /** Body copy; `children` is accepted for the one-line form. */
  text?: string;
  children?: string;
  /** The next step (C5) — e.g. a primary `Button`, below the text. */
  action?: ReactNode;
  /** `alert` for errors (announced, danger glyph); default `status`. */
  role?: "status" | "alert";
  /** One left-aligned muted line (plus `action`) for a list, panel or card body; no centering or glyph. */
  compact?: boolean;
}

export function EmptyState({
  mode,
  glyph,
  title,
  text,
  children,
  action,
  role = "status",
  compact = false
}: EmptyStateProps): JSX.Element {
  const palette = paletteFor(mode);
  const body = text ?? children;
  if (compact) {
    return (
      <div
        role={role}
        style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8 }}
      >
        <span style={{ ...roleStyle("bodySmall", "inherit"), color: palette.inkMuted }}>
          {body}
        </span>
        {action}
      </div>
    );
  }
  return (
    <div
      role={role}
      className="cx-fade-in"
      style={{
        flex: 1,
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        padding: 20,
        textAlign: "center"
      }}
    >
      {glyph ? (
        <span
          aria-hidden="true"
          style={{
            color: role === "alert" ? palette.danger : palette.inkMuted,
            display: "inline-flex"
          }}
        >
          <PhosphorGlyph id={glyph} size={iconSizes.display} />
        </span>
      ) : null}
      {title ? (
        <span
          style={{
            ...sizeStyle("bodySmall", "semibold"),
            color: palette.ink,
            lineHeight: lineHeights.badge
          }}
        >
          {title}
        </span>
      ) : null}
      {body ? (
        <span
          style={{
            ...sizeStyle("caption"),
            color: palette.inkMuted,
            lineHeight: lineHeights.badge,
            maxWidth: 260
          }}
        >
          {body}
        </span>
      ) : null}
      {action ? <div style={{ marginTop: 4, display: "flex", gap: 8 }}>{action}</div> : null}
    </div>
  );
}
