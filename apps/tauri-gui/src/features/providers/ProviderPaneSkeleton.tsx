/** Placeholder of the Providers pane while the list loads: the master rows and the detail's blocks. */

import type { JSX } from "react";
import { paletteFor, radii, withAlpha, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

function Bar({
  mode,
  width,
  height
}: {
  mode: ThemeMode;
  width: number | string;
  height: number;
}): JSX.Element {
  return (
    <div
      className="cx-skeleton cx-fade-in"
      style={{
        width,
        height,
        borderRadius: radii.row,
        background: withAlpha(paletteFor(mode).panelMuted, 0.7)
      }}
    />
  );
}

export function ProviderPaneSkeleton({ mode }: { mode: ThemeMode }): JSX.Element {
  return (
    <div
      role="status"
      aria-label={uiText("providers.view.loading")}
      style={{ display: "flex", gap: 24, padding: "4px 32px 28px" }}
    >
      <div style={{ width: 256, display: "flex", flexDirection: "column", gap: 12 }}>
        {[0, 1, 2, 3, 4, 5].map((row) => (
          <Bar key={row} mode={mode} width="100%" height={40} />
        ))}
      </div>
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 16 }}>
        <Bar mode={mode} width="50%" height={44} />
        <Bar mode={mode} width="100%" height={120} />
        <Bar mode={mode} width="100%" height={220} />
      </div>
    </div>
  );
}
