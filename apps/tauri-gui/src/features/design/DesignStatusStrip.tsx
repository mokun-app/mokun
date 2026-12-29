/**
 * The line over an open design's page: a failure, an export under way (with Cancel) or a confirmation,
 * in that order. A card over the page only, so it moves nothing under the pointer and covers neither the
 * bar nor the page panel's tabs. A confirmation leaves by itself; a failure waits to be read.
 */

import { useEffect, useRef, type JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  elevation,
  iconSizes,
  layers,
  paletteFor,
  radii,
  sizeStyle,
  tileSizes,
  transientMs,
  type ThemeMode
} from "../../ui/theme/tokens.js";

export interface DesignStatusNotice {
  text: string;
  onDismiss: () => void;
  /** It only confirms what the user just did, and leaves by itself. */
  passing?: boolean;
}

interface StripProps {
  mode: ThemeMode;
  error: { text: string; onDismiss: () => void } | null;
  progress: { text: string; onCancel: () => void } | null;
  notice: DesignStatusNotice | null;
}

export function DesignStatusStrip(props: StripProps): JSX.Element | null {
  const { error, progress, notice } = props;
  usePassing(error || progress ? null : notice);
  if (!error && !progress && !notice) return null;
  const palette = paletteFor(props.mode);
  return (
    <div
      style={{
        position: "absolute",
        insetInline: 12,
        top: 8,
        display: "flex",
        justifyContent: "center",
        pointerEvents: "none",
        zIndex: layers.raised
      }}
    >
      <div
        style={{
          pointerEvents: "auto",
          minWidth: 0,
          background: palette.panelBackground,
          border: `1px solid ${palette.borderSoft}`,
          borderRadius: radii.card,
          boxShadow: elevation("overlay")
        }}
      >
        <StatusStrip {...props} />
      </div>
    </div>
  );
}

function usePassing(notice: DesignStatusNotice | null): void {
  const dismiss = useRef(notice?.onDismiss);
  dismiss.current = notice?.onDismiss;
  const text = notice?.passing ? notice.text : null;
  useEffect(() => {
    if (text === null) return;
    const timer = setTimeout(() => dismiss.current?.(), transientMs.toast);
    return () => clearTimeout(timer);
  }, [text]);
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
    padding: "2px 6px 2px 12px"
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
