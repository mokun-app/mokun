/**
 * Changes-tab detail column — Swift `DiffFileDetail` in
 * `WorkspaceChangesPanel.swift`: file header (chip, name, folder, counts, badge) and hunk cards
 * (mono header band, icon discard for tracked files, diff lines on a faint tint). The file's own
 * actions sit in the detail bar of `FilesPanel`. Hunk patch
 * bodies come from `hunkPatchBody` for server reverse-apply.
 */

import type { JSX } from "react";
import {
  hunkPatchBody,
  type GitDiffFile,
  type GitDiffHunk
} from "../../application/inspector-store.js";
import {
  fontStacks,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { FileChip, LineCounts, fileFolder, fileNameSpanName } from "./ChangesFileRow.js";
import { gitBadge } from "./explorer-model.js";
import { RowBadgeCapsule } from "./ExplorerRows.js";

function lineColor(kind: string, mode: ThemeMode): string {
  const palette = paletteFor(mode);
  switch (kind) {
    case "added":
      return palette.success;
    case "removed":
      return palette.danger;
    case "metadata":
      return palette.inkMuted;
    default:
      return palette.inkSecondary;
  }
}

/** Added and removed lines sit on a faint tint of their colour. */
function lineBackground(kind: string, mode: ThemeMode): string {
  return kind === "added" || kind === "removed"
    ? withAlpha(lineColor(kind, mode), LINE_TINT)
    : "transparent";
}

/** @provenance design (Swift `DiffHunkView` line tint at hover-fill strength) */
const LINE_TINT = 0.12;

function HunkCard({
  mode,
  file,
  hunk,
  onDiscardHunk
}: {
  mode: ThemeMode;
  file: GitDiffFile;
  hunk: GitDiffHunk;
  onDiscardHunk: (path: string, patchBody: string) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      style={{
        border: `1px solid ${withAlpha(palette.borderSoft, 0.7)}`,
        borderRadius: radii.row,
        overflow: "hidden"
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "8px 10px",
          background: withAlpha(palette.panelMuted, 0.58)
        }}
      >
        <code
          style={{
            flex: 1,
            minWidth: 0,
            fontFamily: fontStacks.mono,
            ...sizeStyle("caption", "semibold"),
            color: palette.inkSecondary,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis"
          }}
        >
          {hunk.header}
        </code>
        {!file.isUntracked ? (
          <ToolbarButton
            mode={mode}
            label={uiText("inspector.changes.discardHunk", { path: file.path })}
            glyph="arrow-u-up-left"
            onClick={() => onDiscardHunk(file.path, hunkPatchBody(hunk))}
          />
        ) : null}
      </div>
      <div style={{ overflowX: "auto", padding: "4px 0" }}>
        {hunk.lines.map((line, index) => (
          <div
            key={`${hunk.id}-${index}`}
            style={{
              fontFamily: fontStacks.mono,
              ...sizeStyle("caption"),
              lineHeight: 1.5,
              padding: "0 8px",
              minWidth: "fit-content",
              color: lineColor(line.kind, mode),
              background: lineBackground(line.kind, mode),
              whiteSpace: "pre"
            }}
          >
            {line.raw || " "}
          </div>
        ))}
      </div>
    </div>
  );
}

export interface ChangesFileDetailProps {
  mode: ThemeMode;
  selected: GitDiffFile;
  onDiscardHunk: (path: string, patchBody: string) => void;
}

export function ChangesFileDetail({
  mode,
  selected,
  onDiscardHunk
}: ChangesFileDetailProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "0 0 4px" }}>
        <FileChip file={selected} mode={mode} />
        <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
          <span style={{ ...sizeStyle("bodySmall", "semibold"), color: palette.ink }}>
            {fileNameSpanName(selected.path)}
          </span>
          {fileFolder(selected.path) === "" ? null : (
            <span
              style={{
                fontFamily: fontStacks.mono,
                ...sizeStyle("caption"),
                color: palette.inkMuted,
                overflowWrap: "anywhere",
                userSelect: "text"
              }}
            >
              {fileFolder(selected.path)}
            </span>
          )}
        </span>
        <LineCounts mode={mode} file={selected} />
        <RowBadgeCapsule mode={mode} badge={gitBadge(selected.status)} />
      </div>
      {selected.hunks.length === 0 ? (
        <EmptyState
          mode={mode}
          glyph="file"
          title={uiText("inspector.changes.noHunks")}
          text={uiText("inspector.changes.noHunksDetail")}
        />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {selected.hunks.map((hunk) => (
            <HunkCard
              key={hunk.id}
              mode={mode}
              file={selected}
              hunk={hunk}
              onDiscardHunk={onDiscardHunk}
            />
          ))}
        </div>
      )}
    </div>
  );
}
