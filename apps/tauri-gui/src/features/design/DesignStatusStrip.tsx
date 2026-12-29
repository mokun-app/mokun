/**
 * The line under the preview bar: a failure, an export under way (with Cancel) or a confirmation, in
 * that order. It lies over what follows the bar, so showing or dismissing it moves nothing under the
 * pointer.
 */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  iconSizes,
  layers,
  opacity,
  paletteFor,
  sizeStyle,
  tileSizes,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import type { DesignPreviewBarProps } from "./DesignPreviewBar.js";

interface StripProps {
  mode: ThemeMode;
  error: DesignPreviewBarProps["error"];
  progress: DesignPreviewBarProps["exportProgress"];
  notice: DesignPreviewBarProps["notice"];
}

export function DesignStatusStrip(props: StripProps): JSX.Element {
  return (
    <div style={{ position: "relative", zIndex: layers.raised }}>
      <div
        style={{
          position: "absolute",
          insetInline: 0,
          top: 0,
          background: paletteFor(props.mode).panelBackground
        }}
      >
        <StatusStrip {...props} />
      </div>
    </div>
  );
}

function StatusStrip(props: StripProps): JSX.Element | null {
  const { mode, error, progress, notice } = props;
  const palette = paletteFor(mode);
  const text = {
    flex: 1,
    minWidth: 0,
    ...sizeStyle("caption", "medium"),
    display: "-webkit-box",
    WebkitBoxOrient: "vertical",
    WebkitLineClamp: 2,
    overflow: "hidden"
  } as const;
  const strip = {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "2px 6px 2px 12px",
    background: withAlpha(palette.panelMuted, opacity.dimmed)
  } as const;
  const dismiss = (onClick: () => void): JSX.Element => (
    <ToolbarButton
      mode={mode}
      label={uiText("design.bar.dismiss")}
      glyph="x"
      size={tileSizes.xs}
      glyphSize={iconSizes.chevron}
      onClick={onClick}
    />
  );
  if (error) {
    return (
      <div style={strip}>
        <span role="alert" title={error.text} style={{ ...text, color: palette.danger }}>
          {error.text}
        </span>
        {dismiss(error.onDismiss)}
      </div>
    );
  }
  if (progress) {
    return (
      <div role="status" style={strip}>
        <Spinner size="mini" tone="inherit" />
        <span style={{ ...text, color: palette.inkSecondary }}>{progress.text}</span>
        <Button mode={mode} size="compact" variant="secondary" onClick={progress.onCancel}>
          {uiText("design.bar.cancel")}
        </Button>
      </div>
    );
  }
  if (notice) {
    return (
      <div role="status" style={strip}>
        <span title={notice.text} style={{ ...text, color: palette.inkSecondary }}>
          {notice.text}
        </span>
        {dismiss(notice.onDismiss)}
      </div>
    );
  }
  return null;
}
