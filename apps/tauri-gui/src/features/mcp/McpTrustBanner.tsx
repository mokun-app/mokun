/**
 * Inline trust banner (Swift `McpProjectTrustBanner`) shown at the top of the
 * MCP tab when workspace-defined servers await approval.
 */

import type { JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  paletteFor,
  withAlpha,
  type ThemeMode,
  radii,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { Button } from "../../ui/primitives/Button.js";
import { uiText } from "../../i18n/ui-text.js";

export interface McpTrustBannerProps {
  mode: ThemeMode;
  pendingCount: number;
  onReview: () => void;
}

export function McpTrustBanner({ mode, pendingCount, onReview }: McpTrustBannerProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      role="status"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        margin: "10px 32px",
        padding: "12px 16px",
        borderRadius: radii.control,
        background: withAlpha(palette.accent, 0.1),
        border: `1px solid ${withAlpha(palette.accentFill, 0.35)}`
      }}
    >
      <span style={{ color: palette.accent, flexShrink: 0 }}>
        <PhosphorGlyph id="shield" size={iconSizes.toolbar} />
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", ...sizeStyle("body", "semibold"), color: palette.ink }}>
          {uiText("mcp.trust.title")}
        </span>
        <span style={{ display: "block", ...sizeStyle("bodySmall"), color: palette.inkSecondary }}>
          {uiText("mcp.trust.pending", { count: pendingCount })}
        </span>
      </span>
      <Button
        mode={mode}
        variant="primary"
        size="medium"
        aria-label={uiText("mcp.trust.reviewLabel")}
        onClick={onReview}
        style={{ flexShrink: 0 }}
      >
        {uiText("mcp.trust.review")}
      </Button>
    </div>
  );
}
