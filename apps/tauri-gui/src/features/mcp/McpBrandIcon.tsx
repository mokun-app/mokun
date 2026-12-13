/**
 * Official vendor mark tile (Swift `McpBrandIcon`): white 34×34 rounded square
 * with the catalog SVG (or MCP glyph fallback).
 */

import type { JSX } from "react";
import { Icon } from "../../ui/icons/Icon.js";
import { paletteFor, withAlpha, type ThemeMode, radii, iconSizes } from "../../ui/theme/tokens.js";

export interface McpBrandIconProps {
  mode: ThemeMode;
  /** Official Simple Icons SVG from `listMcpConnectorCatalog`. */
  iconSvg?: string | undefined;
  title: string;
}

/** Encode SVG for a data-URI so `#` brand fills survive in WebView. */
export function mcpIconDataUri(svg: string): string {
  if (typeof btoa === "function") {
    // Prefer base64 — utf8 data-URIs still break on some WebKit builds when
    // the path contains unescaped `#` after partial encode mishaps.
    const bytes = new TextEncoder().encode(svg);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return `data:image/svg+xml;base64,${btoa(binary)}`;
  }
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * Inline the catalog SVG (Swift `NSImage(data:)` path) so Chromium paints the
 * mark at device pixels instead of resampling a rasterized `<img>`.
 * AppKit rasterizes Simple Icons slightly denser than Chromium AA — nudge
 * scale and geometricPrecision toward that weight without a second asset set.
 */
export function mcpInlineBrandSvg(svg: string): string {
  return svg
    .replace(/\swidth="[^"]*"/i, "")
    .replace(/\sheight="[^"]*"/i, "")
    .replace(
      /<svg\b/i,
      '<svg width="100%" height="100%" preserveAspectRatio="xMidYMid meet" shape-rendering="geometricPrecision"'
    );
}

export function McpBrandIcon({ mode, iconSvg, title }: McpBrandIconProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <span
      aria-hidden="true"
      title={title}
      style={{
        width: 36,
        height: 36,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        /* Swift continuous corner ≈ slightly softer than CSS circular 8. */
        borderRadius: radii.tile,
        background: "#fff",
        border: `1px solid ${withAlpha(palette.borderSoft, 0.55)}`,
        boxShadow: "0 0.5px 1px rgba(0,0,0,0.06)",
        overflow: "hidden",
        padding: 6,
        boxSizing: "border-box"
      }}
    >
      {iconSvg ? (
        <span
          style={{
            display: "block",
            width: "100%",
            height: "100%",
            lineHeight: 0,
            transform: "scale(1.06)",
            transformOrigin: "center"
          }}
          dangerouslySetInnerHTML={{ __html: mcpInlineBrandSvg(iconSvg) }}
        />
      ) : (
        <Icon id="mcp" size={iconSizes.title} />
      )}
    </span>
  );
}
