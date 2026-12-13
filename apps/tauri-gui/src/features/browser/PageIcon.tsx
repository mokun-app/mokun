/**
 * A page's icon: its favicon (a vetted `data:` image from `readFavicon`) when
 * the runtime has one, else a glyph tile or a letter tile tinted by the host.
 * Sizes from 20 px up sit on a framed tile; the tab strip's 16 px icon is
 * the bare image.
 */

import type { JSX } from "react";
import { letterTint, tileLetter } from "../../domain/browser-favicon.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  tintColor,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";

export interface PageIconProps {
  mode: ThemeMode;
  /** Square edge in px. */
  size: number;
  favicon?: string | undefined;
  /** The address's host: picks the letter tile's tint. */
  host: string;
  /** The page's title (else the host) gives the letter. */
  title?: string;
  /** Instead of the letter: a glyph on an accent tile (a server, not a page). */
  glyph?: string;
}

/**
 * Smallest edge that sits on a framed tile.
 * @provenance design
 */
const FRAMED_FROM = 20;

export function PageIcon({
  mode,
  size,
  favicon,
  host,
  title = "",
  glyph
}: PageIconProps): JSX.Element {
  const palette = paletteFor(mode);
  const framed = size >= FRAMED_FROM;
  if (favicon && !framed) {
    return (
      <img
        src={favicon}
        alt=""
        aria-hidden="true"
        draggable={false}
        style={{ width: size, height: size, flex: "0 0 auto", borderRadius: radii.glyph }}
      />
    );
  }
  const hue = glyph ? palette.accent : tintColor(mode, letterTint(host));
  const tile = {
    width: size,
    height: size,
    flex: "0 0 auto",
    boxSizing: "border-box",
    borderRadius: framed ? radii.tile : radii.badge,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden"
  } as const;
  if (favicon) {
    return (
      <span
        aria-hidden="true"
        style={{
          ...tile,
          background: palette.panelMuted,
          border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`
        }}
      >
        <img
          src={favicon}
          alt=""
          draggable={false}
          style={{ width: Math.round(size * 0.55), height: Math.round(size * 0.55) }}
        />
      </span>
    );
  }
  return (
    <span aria-hidden="true" style={{ ...tile, color: hue, background: withAlpha(hue, 0.16) }}>
      {glyph ? (
        <PhosphorGlyph id={glyph} size={iconSizes.toolbar} />
      ) : (
        <span style={sizeStyle(framed ? "heading" : "badge", "bold")}>
          {tileLetter(title, host)}
        </span>
      )}
    </span>
  );
}
