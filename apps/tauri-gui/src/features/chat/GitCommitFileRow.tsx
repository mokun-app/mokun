/** A file of the commit card: whether it goes in, and opened its places with a tick each. */

import type { JSX } from "react";
import { formatDataSize } from "../../domain/folder-index-presentation.js";
import { basename, parentPath } from "../../domain/workspace-path.js";
import { uiText } from "../../i18n/ui-text.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { DiffStatBadges } from "./TurnFilesChangedParts.js";
import { ToolDiffView } from "./ToolDiffView.js";
import type { GitCommitFile, GitCommitModel } from "./use-git-commit.js";

// @provenance design
export const FILE_ROW_HEIGHT = 26;

interface RowProps {
  mode: ThemeMode;
  file: GitCommitFile;
  model: GitCommitModel;
}

export function GitCommitFileRow({
  mode,
  file,
  model,
  indent
}: RowProps & {
  /** Another file of the list can be opened, so this one keeps the room for the arrow. */
  indent: boolean;
}): JSX.Element {
  const palette = paletteFor(mode);
  const open = model.isOpen(file.path);
  const name = basename(file.path);
  return (
    <li>
      <div
        title={file.path}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          height: FILE_ROW_HEIGHT,
          ...sizeStyle("caption"),
          color: palette.inkMuted
        }}
      >
        {file.divisible ? (
          <ToolbarButton
            mode={mode}
            size={ARROW_SIZE}
            glyph={open ? "caret-down" : "caret-right"}
            label={uiText(open ? "changesReview.hidePlaces" : "changesReview.showPlaces", { name })}
            aria-expanded={open}
            onClick={() => void model.toggleOpen(file.path)}
          />
        ) : indent ? (
          <span style={{ width: ARROW_SIZE, flexShrink: 0 }} />
        ) : null}
        <FileTick mode={mode} file={file} model={model} />
        {file.change === "modified" ? null : (
          <span style={sizeStyle("badge", "semibold")}>
            {uiText(`changesReview.${file.change}`)}
          </span>
        )}
        {file.bytes ? <span>{formatDataSize(file.bytes)}</span> : null}
        <DiffStatBadges mode={mode} additions={file.insertions} deletions={file.deletions} />
      </div>
      {open ? <FileHunks mode={mode} file={file} model={model} /> : null}
    </li>
  );
}

// @provenance design
const ARROW_SIZE = 20;

function FileTick({ mode, file, model }: RowProps): JSX.Element {
  const palette = paletteFor(mode);
  const extent = model.extent(file.path);
  const aside = file.otherChanges ? uiText("changesReview.otherChanges") : parentPath(file.path);
  const clipped = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;
  return (
    <label style={{ display: "flex", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}>
      <input
        type="checkbox"
        className="cx-checkbox"
        checked={extent === "whole"}
        ref={(box) => {
          if (box) box.indeterminate = extent === "part";
        }}
        onChange={() => model.toggle(file.path)}
      />
      <span
        style={{
          ...clipped,
          flexShrink: 0,
          maxWidth: "70%",
          color: extent === "none" ? palette.inkMuted : palette.ink,
          textDecoration: file.change === "deleted" ? "line-through" : undefined
        }}
      >
        {basename(file.path)}
      </span>
      {aside ? <span style={clipped}>{aside}</span> : null}
    </label>
  );
}

function FileHunks({ mode, file, model }: RowProps): JSX.Element {
  const found = model.hunksOf(file.path);
  if (found === null) return <Spinner size="mini" tone="muted" />;
  const hunks = "hunks" in found ? found.hunks : [];
  if (hunks.length === 0) {
    return (
      <p style={{ margin: "0 0 8px", ...sizeStyle("caption"), color: paletteFor(mode).inkMuted }}>
        {("reason" in found && found.reason) || uiText("changesReview.noPlaces")}
      </p>
    );
  }
  return (
    <div style={{ paddingBottom: 8 }}>
      <ToolDiffView
        mode={mode}
        diff={hunks.map((hunk) => hunk.text).join("\n")}
        path={file.path}
        hunkControl={(index) => ({
          kind: "choice",
          label: uiText("changesReview.takePlace", { number: index + 1 }),
          note: hunks[index]?.otherChanges ? uiText("changesReview.otherChanges") : null,
          chosen: model.holdsHunk(file.path, hunks[index]?.id ?? ""),
          toggle: () => model.toggleHunk(file.path, hunks[index]?.id ?? "")
        })}
      />
    </div>
  );
}
