/**
 * The window while the runtime starts — Swift `MokunLaunchSkeleton`
 * (`App/MokunSkeleton.swift`): a title and a line of what is being prepared
 * over a column of shimmering bars, each peaking a little after the one above.
 */

import type { CSSProperties, JSX } from "react";
import { paletteFor, radii, roleStyle, withAlpha, type ThemeMode } from "../theme/tokens.js";

/** @provenance design mirrors the 420pt bar column of the Swift MokunLaunchSkeleton */
const BAR_COLUMN_WIDTH = 420;
/** @provenance design mirrors the 0.09 s shimmer stagger of the Swift MokunSkeletonBar */
const STAGGER_MS = 90;

interface Bar {
  /** Share of the column, or a fixed width in px. */
  width: number;
  fixed?: boolean;
  height: number;
  opacity: number;
  pill?: boolean;
}

const LINES: Bar[] = [0.92, 0.68, 0.84, 0.54, 0.76, 0.62].map((width) => ({
  width,
  height: 13,
  opacity: 0.72
}));
const LEAD: Bar = { width: 0.38, height: 10, opacity: 0.55 };
const CHIPS: Bar[] = [
  { width: 88, fixed: true, height: 28, opacity: 0.55, pill: true },
  { width: 72, fixed: true, height: 28, opacity: 0.55, pill: true },
  { width: 96, fixed: true, height: 28, opacity: 0.45, pill: true }
];

export function LaunchSkeleton(props: {
  mode: ThemeMode;
  title: string;
  detail?: string;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  const bar = (spec: Bar, index: number): JSX.Element => {
    const style: CSSProperties & Record<"--cx-skeleton-delay", string> = {
      width: spec.fixed ? spec.width : `${spec.width * 100}%`,
      height: spec.height,
      flex: "none",
      borderRadius: spec.pill ? radii.row : radii.badge,
      background: withAlpha(palette.borderSoft, spec.opacity),
      "--cx-skeleton-delay": `${index * STAGGER_MS}ms`
    };
    return <div key={index} className="cx-skeleton" style={style} />;
  };
  return (
    <div
      role="status"
      aria-label={props.title}
      className="cx-fade-in"
      style={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 24,
        padding: "0 32px",
        boxSizing: "border-box"
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 6,
          textAlign: "center"
        }}
      >
        <span style={{ ...roleStyle("modalTitle"), color: palette.ink }}>{props.title}</span>
        {props.detail ? (
          <span style={{ ...roleStyle("body"), color: palette.inkSecondary }}>{props.detail}</span>
        ) : null}
      </div>
      <div
        aria-hidden="true"
        style={{
          width: "100%",
          maxWidth: BAR_COLUMN_WIDTH,
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          gap: 12
        }}
      >
        {[LEAD, ...LINES].map(bar)}
        <div style={{ display: "flex", gap: 10, paddingTop: 6 }}>
          {CHIPS.map((spec, index) => bar(spec, LINES.length + 1 + index))}
        </div>
      </div>
    </div>
  );
}
