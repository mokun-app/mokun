/**
 * The downloads of this chat's browser (`browserPane.downloads`), drawn as a
 * card over the page's top right: progress while running, Open and Show in
 * the file manager (through the native opener) once saved, the error when it failed.
 */

import type { JSX } from "react";
import { formatDownloadSize, type BrowserDownloadView } from "../../domain/browser-pane.js";
import { Button } from "../../ui/primitives/Button.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  layers,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { platformCopy } from "../../domain/capabilities.js";
import { uiText } from "../../i18n/ui-text.js";
import { useUiPlatform } from "../../ui/ui-platform.js";

export interface BrowserDownloadsPanelProps {
  mode: ThemeMode;
  downloads: readonly BrowserDownloadView[];
  onOpen: (path: string, reveal: boolean) => void;
}

function statusLine(download: BrowserDownloadView): string {
  if (download.state === "failed") {
    return uiText("browser.downloads.failed", { error: download.error ?? "" });
  }
  const size = download.bytes === null ? "" : formatDownloadSize(download.bytes);
  return download.state === "running"
    ? [uiText("browser.downloads.running"), size].filter(Boolean).join(" · ")
    : size;
}

export function BrowserDownloadsPanel({
  mode,
  downloads,
  onOpen
}: BrowserDownloadsPanelProps): JSX.Element {
  const platform = useUiPlatform();
  const palette = paletteFor(mode);
  return (
    <div
      role="region"
      aria-label={uiText("browser.downloads.title")}
      style={{
        position: "absolute",
        top: 8,
        right: 8,
        zIndex: layers.raised,
        width: "min(320px, calc(100% - 16px))",
        maxHeight: "60%",
        overflowY: "auto",
        boxSizing: "border-box",
        padding: 8,
        borderRadius: radii.card,
        background: palette.panelBackground,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
        display: "flex",
        flexDirection: "column",
        gap: 8
      }}
    >
      {downloads.length === 0 ? (
        <div style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
          {uiText("browser.downloads.empty")}
        </div>
      ) : (
        [...downloads].reverse().map((download) => (
          <div key={download.id} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div
              title={download.name}
              style={{
                ...sizeStyle("body", "semibold"),
                color: palette.ink,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap"
              }}
            >
              {download.name}
            </div>
            <div
              style={{
                ...sizeStyle("caption"),
                color: download.state === "failed" ? palette.danger : palette.inkMuted
              }}
            >
              {statusLine(download)}
            </div>
            {download.state === "running" ? (
              <progress style={{ width: "100%" }} aria-label={download.name} />
            ) : null}
            {download.state === "done" && download.path ? (
              <div style={{ display: "flex", gap: 6 }}>
                <Button
                  mode={mode}
                  variant="secondary"
                  size="compact"
                  onClick={() => onOpen(download.path ?? "", false)}
                >
                  {uiText("browser.downloads.open")}
                </Button>
                <Button
                  mode={mode}
                  variant="secondary"
                  size="compact"
                  onClick={() => onOpen(download.path ?? "", true)}
                >
                  {platformCopy(platform).revealInFileManager}
                </Button>
              </div>
            ) : null}
          </div>
        ))
      )}
    </div>
  );
}
