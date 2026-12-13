/** The sidebar list while its first answer is on the way (Swift `MokunListSkeleton`): quiet shimmering rows. */

import type { JSX } from "react";
import {
  paletteFor,
  radii,
  sidebarMetrics,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { NAV_ROW } from "./SidebarNavRow.js";

/** Row widths (% of the list), so the bars do not read as a table. @provenance design */
const WIDTHS = [78, 62, 88, 54, 72, 66, 82];

export function SidebarListSkeleton({
  mode,
  rows,
  label
}: {
  mode: ThemeMode;
  rows: number;
  label: string;
}): JSX.Element {
  const bar = withAlpha(paletteFor(mode).borderSoft, 0.72);
  return (
    <div
      role="status"
      aria-label={label}
      className="cx-fade-in"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 2,
        padding: `4px ${NAV_ROW.insetX}px`
      }}
    >
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          aria-hidden="true"
          style={{ height: sidebarMetrics.rowHeight, display: "flex", alignItems: "center" }}
        >
          <div
            className="cx-skeleton"
            style={{
              height: 12,
              width: `${WIDTHS[index % WIDTHS.length]}%`,
              borderRadius: radii.badge,
              background: bar
            }}
          />
        </div>
      ))}
    </div>
  );
}
