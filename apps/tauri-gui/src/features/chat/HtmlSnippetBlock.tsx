/**
 * HTML fenced-block chrome (Swift `HTMLSnippetBlock`): header with Copy +
 * Preview/Code toggle; preview in a sandboxed iframe (no scripts). The
 * preview document's colors come from the palette (no retyped hex).
 */

import { Divider } from "../../ui/primitives/Divider.js";
import type { JSX } from "react";
import { useMemo, useState } from "react";
import { useTransientFlag } from "../../ui/primitives/use-transient-flag.js";
import { sanitizeDocumentHtml } from "../../ui/markdown/html-sanitize.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  fontStacks,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  iconSizes,
  tileSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { trimEnds } from "../../domain/char-trim.js";

export interface HtmlSnippetBlockProps {
  mode: ThemeMode;
  html: string;
}

function documentShell(body: string, mode: ThemeMode): string {
  const { panelBackground: bg, ink: fg } = paletteFor(mode);
  return `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;padding:16px;background:${bg};color:${fg};
font:14px ${fontStacks.chrome};line-height:1.45}
img,video,canvas,iframe{max-width:100%}
</style></head><body>${body}</body></html>`;
}

export function HtmlSnippetBlock({ mode, html }: HtmlSnippetBlockProps): JSX.Element {
  const palette = paletteFor(mode);
  const [showPreview, setShowPreview] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [copied, flashCopied] = useTransientFlag();
  const trimmed = trimEnds(html, "\n");
  const srcDoc = useMemo(() => {
    const clean = sanitizeDocumentHtml(trimmed);
    return documentShell(clean || "<p></p>", mode);
  }, [trimmed, mode]);

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard?.writeText(trimmed);
      flashCopied();
    } catch {
      /* clipboard may be unavailable in tests */
    }
  };

  return (
    <div
      data-code-kind="html"
      style={{
        margin: "8px 0",
        borderRadius: radii.row,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
        background: palette.panelBackground,
        overflow: "hidden",
        maxWidth: "100%"
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: "8px 10px",
          background: palette.panelBackground
        }}
      >
        <span style={{ color: palette.inkMuted, display: "inline-flex" }}>
          <PhosphorGlyph id="code" size={iconSizes.inline} />
        </span>
        <span
          style={{
            fontFamily: fontStacks.mono,
            ...sizeStyle("caption", "semibold"),
            color: palette.inkMuted
          }}
        >
          {uiText("chat.html.badge")}
        </span>
        <span style={{ flex: 1 }} />
        <ToolbarButton
          mode={mode}
          label={copied ? uiText("chat.common.copied") : uiText("chat.html.copySource")}
          title={uiText("chat.html.copySource")}
          glyph={copied ? "check" : "copy"}
          size={tileSizes.sm}
          onClick={() => void copy()}
          style={copied ? { color: palette.success } : undefined}
        />
        {showPreview ? (
          <ToolbarButton
            mode={mode}
            label={
              expanded ? uiText("chat.html.collapsePreview") : uiText("chat.html.expandPreview")
            }
            glyph={expanded ? "arrows-in" : "arrows-out"}
            size={tileSizes.sm}
            onClick={() => setExpanded((value) => !value)}
          />
        ) : null}
        <button
          type="button"
          aria-pressed={showPreview}
          aria-label={showPreview ? uiText("chat.html.showSource") : uiText("chat.html.render")}
          onClick={() => setShowPreview((value) => !value)}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            padding: "4px 8px",
            borderRadius: radii.segment,
            ...sizeStyle("caption", "semibold"),
            color: showPreview ? palette.inkSecondary : palette.accent,
            background: showPreview
              ? withAlpha(palette.panelMuted, 0.7)
              : withAlpha(palette.accent, 0.12),
            border: `0.75px solid ${
              showPreview ? withAlpha(palette.borderSoft, 0.5) : withAlpha(palette.accentFill, 0.28)
            }`
          }}
        >
          <PhosphorGlyph id={showPreview ? "code" : "play"} size={iconSizes.tiny} />
          {showPreview ? uiText("chat.html.code") : uiText("chat.canvas.preview")}
        </button>
      </div>
      <Divider mode={mode} />
      {showPreview ? (
        <iframe
          title={uiText("chat.html.previewFrame")}
          sandbox=""
          srcDoc={srcDoc}
          style={{
            display: "block",
            width: "100%",
            height: expanded ? 560 : 320,
            border: "none",
            background: palette.panelBackground
          }}
        />
      ) : (
        <pre
          style={{
            margin: 0,
            padding: "8px 10px",
            fontFamily: fontStacks.mono,
            ...sizeStyle("bodySmall"),
            color: palette.ink,
            whiteSpace: "pre",
            overflowX: "auto",
            borderRadius: radii.row
          }}
        >
          {trimmed}
        </pre>
      )}
    </div>
  );
}
