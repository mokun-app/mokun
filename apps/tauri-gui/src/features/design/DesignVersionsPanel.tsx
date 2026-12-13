/**
 * A design page's earlier versions (Swift `DesignVersionsPanel`):
 * show one in the preview, go back to the current page, or restore one. A card of its own in the
 * Canvas; `embedded` fills the page panel's History view instead.
 */

import { EmptyState } from "../../ui/primitives/EmptyState.js";
import type { JSX } from "react";
import type { DesignVersions } from "../../app/use-design-versions.js";
import { Button } from "../../ui/primitives/Button.js";
import { menuSurfaceStyle } from "../../ui/primitives/Menu.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  paletteFor,
  withAlpha,
  type ThemeMode,
  radii,
  tileSizes,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { designVersionLead } from "../../domain/design-version-row.js";
import { uiText } from "../../i18n/ui-text.js";

export function DesignVersionsPanel(props: {
  mode: ThemeMode;
  versions: DesignVersions;
  /** Locale-aware "when" for a run start (epoch ms). */
  formatTime: (epochMs: number) => string;
  /** Fills the page panel's tab: no card, width or height of its own. */
  embedded?: boolean | undefined;
  /** "Copied from …": where the page started, shown as the oldest entry; absent for a page that is no copy. */
  copiedFrom?: string | null | undefined;
}): JSX.Element {
  const { mode, versions } = props;
  const palette = paletteFor(mode);
  const row = (selected: boolean) => ({
    display: "grid",
    gridTemplateColumns: "1fr auto auto",
    alignItems: "center",
    gap: 6,
    padding: "6px 4px",
    borderRadius: radii.segment,
    background: selected ? withAlpha(palette.accent, 0.1) : "transparent"
  });
  return (
    <div
      role="dialog"
      aria-label={uiText("design.versions.label")}
      style={
        props.embedded
          ? {
              flex: 1,
              minHeight: 0,
              overflowY: "auto",
              padding: 10,
              display: "grid",
              gap: 4,
              alignContent: "start"
            }
          : { ...menuSurfaceStyle(mode), width: 340, padding: 10, display: "grid", gap: 4 }
      }
    >
      <div style={row(versions.shown === null)}>
        <span style={{ ...sizeStyle("caption", "semibold"), color: palette.ink }}>
          {uiText("design.versions.current")}
        </span>
        <span />
        <Button mode={mode} size="compact" variant="ghost" onClick={versions.showCurrent}>
          {uiText("design.versions.show")}
        </Button>
      </div>
      {versions.loading ? (
        <span
          role="status"
          style={{ ...sizeStyle("caption"), color: palette.inkMuted, padding: "4px" }}
        >
          {uiText("design.versions.loading")}
        </span>
      ) : null}
      {!versions.loading && !versions.error && versions.versions.length === 0 ? (
        <EmptyState compact mode={mode} text={uiText("design.versions.empty")} />
      ) : null}
      {(versions.loading ? [] : versions.versions).map((version) => (
        <div key={version.runId} style={row(versions.shown === version.runId)}>
          <span style={{ display: "grid", minWidth: 0 }}>
            <span
              title={version.label}
              style={{
                ...sizeStyle("caption"),
                color: palette.ink,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap"
              }}
            >
              {designVersionLead(version) ??
                uiText("design.common.before", { label: version.label })}
            </span>
            <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
              {props.formatTime(version.startedAt)}
            </span>
          </span>
          {version.snapshotPath ? (
            <>
              <Button
                mode={mode}
                size="compact"
                variant="ghost"
                onClick={() => versions.show(version)}
              >
                {uiText("design.versions.show")}
              </Button>
              <Button
                mode={mode}
                size="compact"
                disabled={versions.restoring}
                onClick={() => void versions.restore(version)}
              >
                {uiText("design.common.restore")}
              </Button>
            </>
          ) : (
            <span
              style={{ gridColumn: "span 2", ...sizeStyle("caption"), color: palette.inkMuted }}
            >
              {uiText("design.versions.createdHere")}
            </span>
          )}
        </div>
      ))}
      {props.copiedFrom && !versions.loading ? (
        <span
          title={props.copiedFrom}
          style={{ ...sizeStyle("caption"), color: palette.inkMuted, padding: "4px" }}
        >
          {props.copiedFrom}
        </span>
      ) : null}
      {versions.error ? (
        <span
          role="alert"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 4,
            ...sizeStyle("caption"),
            color: palette.danger
          }}
        >
          <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{versions.error}</span>
          <ToolbarButton
            mode={mode}
            label={uiText("design.bar.dismiss")}
            glyph="x"
            size={tileSizes.xs}
            glyphSize={iconSizes.chevron}
            onClick={versions.dismissError}
          />
        </span>
      ) : null}
    </div>
  );
}
