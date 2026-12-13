/**
 * Changes-tab file row — Swift `DiffFileRow` in `WorkspaceChangesPanel.swift`:
 * one line: kind chip on the git tint, middle-truncated file name over its folder, +/− counters,
 * status badge and a drill-in chevron on an 8 pt padded, radius-8 row.
 */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import type { GitDiffFile } from "../../application/inspector-store.js";
import {
  fontStacks,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { explorerFileGlyph, gitBadge } from "./explorer-model.js";
import { badgeHex, RowBadgeCapsule } from "./ExplorerRows.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { StartEllipsisText } from "../../ui/primitives/StartEllipsisText.js";

/** Swift `DiffFileRow.statusColor`: the one git-status tint (`gitBadge` tone). */
function statusColor(file: GitDiffFile, mode: ThemeMode): string {
  return badgeHex(gitBadge(file.status).tone, mode);
}

export function DiffFileRow({
  mode,
  file,
  isSelected,
  onSelect
}: {
  mode: ThemeMode;
  file: GitDiffFile;
  isSelected: boolean;
  onSelect: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const folder = fileFolder(file.path);
  return (
    <button
      type="button"
      aria-current={isSelected ? "true" : undefined}
      aria-label={uiText("inspector.changes.showFile", { path: file.path })}
      onClick={onSelect}
      className="cx-hover-row"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        width: "100%",
        padding: 8,
        borderRadius: radii.row,
        textAlign: "start",
        background: isSelected ? withAlpha(palette.panelBackground, 0.96) : "transparent",
        border: `1px solid ${isSelected ? withAlpha(palette.border, 0.75) : "transparent"}`
      }}
    >
      <FileChip file={file} mode={mode} />
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
        <StartEllipsisText
          style={{
            ...sizeStyle("caption", "semibold"),
            color: isSelected ? palette.ink : palette.inkSecondary
          }}
        >
          {middleTruncate(fileNameSpanName(file.path), 26)}
        </StartEllipsisText>
        {folder === "" ? null : (
          <span
            style={{
              fontFamily: fontStacks.mono,
              ...sizeStyle("badge"),
              color: palette.inkMuted,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis"
            }}
          >
            {folder}
          </span>
        )}
      </span>
      <LineCounts mode={mode} file={file} />
      <RowBadgeCapsule mode={mode} badge={gitBadge(file.status)} />
      <span aria-hidden="true" style={{ color: palette.inkMuted, display: "inline-flex" }}>
        <PhosphorGlyph id="caret-right" size={iconSizes.chevron} />
      </span>
    </button>
  );
}

/** The file's kind glyph on its git tint. */
export function FileChip({ file, mode }: { file: GitDiffFile; mode: ThemeMode }): JSX.Element {
  const tone = statusColor(file, mode);
  return (
    <span
      aria-hidden="true"
      style={{
        width: 24,
        height: 24,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: radii.segment,
        background: withAlpha(tone, 0.12),
        color: tone,
        flexShrink: 0
      }}
    >
      <PhosphorGlyph id={explorerFileGlyph(fileNameSpanName(file.path))} size={iconSizes.control} />
    </span>
  );
}

/** `+n −n` of one file. */
export function LineCounts({ file, mode }: { file: GitDiffFile; mode: ThemeMode }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <span
      style={{
        display: "flex",
        gap: 6,
        flexShrink: 0,
        fontFamily: fontStacks.mono,
        ...sizeStyle("badge", "semibold")
      }}
    >
      <span style={{ color: withAlpha(palette.success, 0.85) }}>+{file.insertions}</span>
      <span style={{ color: withAlpha(palette.danger, 0.82) }}>−{file.deletions}</span>
    </span>
  );
}

/** Last path segment (Swift `DiffFile.fileName`). */
export function fileNameSpanName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** The folder part of a path, "" for a file at the project root: the name says the rest. */
export function fileFolder(path: string): string {
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return cut > 0 ? path.slice(0, cut) : "";
}

/** Middle-truncation for long file names (keeps the extension visible). */
function middleTruncate(name: string, limit: number): string {
  if (name.length <= limit) return name;
  return `${name.slice(0, Math.max(1, limit - 4))}…${name.slice(-3)}`;
}
