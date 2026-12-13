/**
 * Non-code editor surfaces: live Markdown preview (the app's transcript
 * renderer — raw HTML stays inert, links pass the safe-link policy), image /
 * SVG preview with dimensions and size, and the informative placeholder for
 * files the runtime refuses as text.
 */

import { useState, type JSX } from "react";
import { artifactSizeLabel } from "../../domain/artifact-kind.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import {
  paletteFor,
  withAlpha,
  type ThemeMode,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { MarkdownRenderer } from "../chat/MarkdownRenderer.js";

export function MarkdownPreview({ mode, text }: { mode: ThemeMode; text: string }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      aria-label={uiText("editor.preview.markdown")}
      style={{
        height: "100%",
        overflow: "auto",
        padding: "20px 28px 40px",
        background: palette.panelBackground,
        boxSizing: "border-box"
      }}
    >
      <div style={{ maxWidth: 820, margin: "0 auto" }}>
        <MarkdownRenderer mode={mode} text={text} />
      </div>
    </div>
  );
}

export function ImagePreview({
  mode,
  src,
  label,
  sizeBytes,
  mimeType
}: {
  mode: ThemeMode;
  src: string;
  label: string;
  sizeBytes: number | null;
  mimeType: string;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const checker = withAlpha(palette.inkMuted, mode === "dark" ? 0.14 : 0.1);
  const facts = [
    dimensions ? `${dimensions.width} × ${dimensions.height}` : null,
    sizeBytes !== null ? artifactSizeLabel(sizeBytes) : null,
    mimeType
  ].filter((fact): fact is string => Boolean(fact));
  return (
    <div
      aria-label={uiText("editor.preview.image")}
      style={{ height: "100%", display: "flex", flexDirection: "column", minHeight: 0 }}
    >
      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflow: "auto",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
          backgroundColor: palette.panelBackground,
          backgroundImage: `linear-gradient(45deg, ${checker} 25%, transparent 25%, transparent 75%, ${checker} 75%), linear-gradient(45deg, ${checker} 25%, transparent 25%, transparent 75%, ${checker} 75%)`,
          backgroundSize: "16px 16px",
          backgroundPosition: "0 0, 8px 8px"
        }}
      >
        {failed ? (
          <EmptyState mode={mode} glyph="image" text={uiText("editor.preview.imageFailed")} />
        ) : (
          <img
            src={src}
            alt={label}
            onLoad={(event) =>
              setDimensions({
                width: event.currentTarget.naturalWidth,
                height: event.currentTarget.naturalHeight
              })
            }
            onError={() => setFailed(true)}
            style={{
              maxWidth: "100%",
              maxHeight: "100%",
              objectFit: "contain",
              imageRendering: "auto"
            }}
          />
        )}
      </div>
      <div
        style={{
          padding: "4px 12px",
          ...sizeStyle("caption"),
          color: palette.inkSecondary,
          borderTop: `1px solid ${withAlpha(palette.borderSoft, 0.75)}`
        }}
      >
        {facts.join(" · ")}
      </div>
    </div>
  );
}

export function FilePlaceholder({
  mode,
  title,
  detail,
  onOpenExternal
}: {
  mode: ThemeMode;
  title: string;
  detail: string;
  onOpenExternal?: (() => void) | undefined;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      style={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 4,
        padding: 24,
        boxSizing: "border-box",
        background: palette.panelBackground
      }}
    >
      <EmptyState mode={mode} glyph="file" title={title} text={detail} />
      {onOpenExternal ? (
        <Button mode={mode} variant="secondary" onClick={onOpenExternal}>
          <PhosphorGlyph id="arrow-square-out" size={iconSizes.inline} />
          {uiText("editor.placeholder.openExternal")}
        </Button>
      ) : null}
    </div>
  );
}
