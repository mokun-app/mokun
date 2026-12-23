/** The small shared pieces of the local-model views: fit, progress, memory. */

import type { JSX } from "react";
import type { LocalDownloadRow, LocalMemoryUse, LocalModelFit } from "@mokun/runtime/ipc/browser";
import { paletteFor, radii, sizeStyle, withAlpha, type ThemeMode } from "../../ui/theme/tokens.js";
import { failureText, fitText, progressText } from "./local-model-text.js";

const FIT_TONE = { fits: "success", tight: "warning", tooLarge: "danger" } as const;

export function StateDot({
  mode,
  tone
}: {
  mode: ThemeMode;
  tone: "success" | "warning" | "danger";
}): JSX.Element {
  return (
    <span
      aria-hidden="true"
      style={{
        width: 7,
        height: 7,
        flexShrink: 0,
        borderRadius: "50%",
        background: paletteFor(mode)[tone]
      }}
    />
  );
}

/** "Fits well", "Tight" or "Too large", with its colour. */
export function FitLabel({ mode, fit }: { mode: ThemeMode; fit: LocalModelFit }): JSX.Element {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        flexShrink: 0,
        whiteSpace: "nowrap",
        ...sizeStyle("caption"),
        color: paletteFor(mode).inkSecondary
      }}
    >
      <StateDot mode={mode} tone={FIT_TONE[fit]} />
      {fitText(fit)}
    </span>
  );
}

/** The bar of a download with its amount and time, or why it stopped. */
export function DownloadProgress({
  mode,
  download
}: {
  mode: ThemeMode;
  download: LocalDownloadRow;
}): JSX.Element {
  const palette = paletteFor(mode);
  const failed = download.phase === "failed";
  const percent =
    download.totalBytes > 0 ? Math.min(100, (download.bytes / download.totalBytes) * 100) : 0;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, paddingTop: 2 }}>
      <div
        role="progressbar"
        aria-label={download.name}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.floor(percent)}
        aria-valuetext={progressText(download)}
        style={{
          height: 6,
          borderRadius: radii.pill,
          overflow: "hidden",
          background: palette.panelMuted
        }}
      >
        <div style={{ width: `${percent}%`, height: "100%", background: palette.accentFill }} />
      </div>
      <span
        style={{
          ...sizeStyle("bodySmall"),
          fontVariantNumeric: "tabular-nums",
          color: failed ? palette.danger : palette.inkSecondary
        }}
      >
        {failed ? failureText(download) : progressText(download)}
      </span>
    </div>
  );
}

/** The computer's memory with the model's and the conversation's part of it; the words stand beside it. */
export function MemoryBar({
  mode,
  memory,
  totalMiB
}: {
  mode: ThemeMode;
  memory: LocalMemoryUse;
  totalMiB: number;
}): JSX.Element {
  const palette = paletteFor(mode);
  const part = (mib: number, background: string): JSX.Element => (
    <div style={{ width: `${Math.min(100, (mib / totalMiB) * 100)}%`, background }} />
  );
  return (
    <div
      aria-hidden="true"
      style={{
        display: "flex",
        gap: 1,
        height: 10,
        borderRadius: radii.pill,
        overflow: "hidden",
        background: palette.panelMuted,
        boxShadow: `inset 0 0 0 1px ${withAlpha(palette.borderSoft, 0.6)}`
      }}
    >
      {part(memory.modelMiB, palette.inkMuted)}
      {part(memory.conversationMiB, palette.accentFill)}
    </div>
  );
}
