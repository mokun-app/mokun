/**
 * The canvas loading state — Swift `MokunPageSkeleton` (`App/MokunSkeleton.swift`):
 * a page-shaped card (eyebrow, heading, hero, three tiles) on shimmering bars,
 * centered in the pane and capped at 520 px, with an optional caption below.
 */

import type { CSSProperties, JSX } from "react";
import { paletteFor, withAlpha, radii, sizeStyle, type ThemeMode } from "../theme/tokens.js";

/** @provenance design mirrors the 520pt cap of the Swift MokunPageSkeleton */
const CARD_MAX_WIDTH = 520;

interface BarSpec {
  height: number;
  radius: number;
  width?: number | string;
  maxWidth?: number;
}

const HERO: BarSpec[] = [
  { height: 10, radius: radii.badge, width: 120 },
  { height: 28, radius: radii.row },
  { height: 14, radius: radii.badge, maxWidth: 260 },
  { height: 140, radius: radii.panel }
];

export function PageSkeleton(props: { mode: ThemeMode; caption?: string }): JSX.Element {
  const palette = paletteFor(props.mode);
  const bar = (spec: BarSpec, key: number, flex?: boolean): JSX.Element => {
    const style: CSSProperties = {
      height: spec.height,
      borderRadius: spec.radius,
      background: withAlpha(palette.borderSoft, 0.72),
      width: spec.width,
      maxWidth: spec.maxWidth,
      flex: flex ? 1 : undefined
    };
    return <div key={key} className="cx-skeleton" style={style} />;
  };
  return (
    <div
      role="status"
      aria-label={props.caption}
      className="cx-fade-in"
      style={{
        flex: 1,
        minHeight: 0,
        minWidth: 0,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 16,
        padding: 24
      }}
    >
      <div
        aria-hidden="true"
        style={{
          width: "100%",
          maxWidth: CARD_MAX_WIDTH,
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          gap: 14,
          padding: 24,
          borderRadius: radii.panel,
          background: palette.panelBackground,
          border: `1px solid ${palette.borderSoft}`
        }}
      >
        {HERO.map((spec, index) => bar(spec, index))}
        <div style={{ display: "flex", gap: 12 }}>
          {[0, 1, 2].map((tile) => bar({ height: 80, radius: radii.panel }, tile, true))}
        </div>
      </div>
      {props.caption ? (
        <span style={{ ...sizeStyle("caption", "medium"), color: palette.inkMuted }}>
          {props.caption}
        </span>
      ) : null}
    </div>
  );
}
