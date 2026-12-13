/**
 * The one header row of a side pane or panel — Swift `MokunPaneHeader`: a fixed
 * `headerMetrics.paneHeight` row with a status/title area and trailing actions. `inset`
 * "page" aligns the row to the page inset of a Settings page instead of the
 * pane inset. The canvas / preview bar (`CanvasHeader`) is its own family.
 */

import type { JSX, ReactNode } from "react";
import {
  headerMetrics,
  paletteFor,
  type DividerStrength,
  type ThemeMode,
  sizeStyle
} from "../theme/tokens.js";
import { Divider } from "./Divider.js";

export function PaneHeader({
  mode,
  children,
  actions,
  inset = "pane",
  divider
}: {
  mode: ThemeMode;
  /** Leading status / title; truncates before the actions do. */
  children?: ReactNode;
  actions?: ReactNode;
  inset?: "pane" | "page";
  /** A line under the row. */
  divider?: DividerStrength | undefined;
}): JSX.Element {
  const palette = paletteFor(mode);
  const lead = inset === "page" ? headerMetrics.pageInset : headerMetrics.paneLeadingInset;
  const trail = inset === "page" ? headerMetrics.pageInset : headerMetrics.paneTrailingInset;
  return (
    <>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: headerMetrics.paneActionSpacing,
          height: headerMetrics.paneHeight,
          flexShrink: 0,
          boxSizing: "border-box",
          paddingInlineStart: lead,
          paddingInlineEnd: trail
        }}
      >
        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: "flex",
            alignItems: "center",
            gap: 6,
            ...sizeStyle("caption", "medium"),
            color: palette.inkMuted,
            whiteSpace: "nowrap",
            overflow: "hidden"
          }}
        >
          {children}
        </div>
        {actions ? (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: headerMetrics.paneActionSpacing,
              flexShrink: 0
            }}
          >
            {actions}
          </div>
        ) : null}
      </div>
      {divider ? <Divider mode={mode} strength={divider} /> : null}
    </>
  );
}
