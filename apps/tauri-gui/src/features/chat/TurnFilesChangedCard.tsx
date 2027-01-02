/**
 * Cursor-style “N Files Changed” card (Swift `TurnFilesChangedCard`): Review
 * and every file open the turn's changes beside the chat.
 */

import { Divider } from "../../ui/primitives/Divider.js";
import type { JSX } from "react";
import type { TurnFilesChangedFileView, TurnFilesChangedView } from "../../domain/presentation.js";
import {
  useStashedFiles,
  useUndoneFiles,
  type ChangesReview
} from "../../application/changes-review.js";
import {
  filesChangedHeaderTitle,
  visibleChangedFiles,
  type DiffHydrationSource
} from "../../application/diff-apply-plane.js";
import { paletteFor, radii, withAlpha, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import type { ChangesReviewActions } from "./use-changes-review.js";
import { useLoadUndoneFiles } from "./use-load-undone-files.js";
import { DiffStatBadges, FileKindGlyph, linkButtonStyle } from "./TurnFilesChangedParts.js";

export interface TurnFilesChangedCardProps {
  mode: ThemeMode;
  summary: TurnFilesChangedView;
  checkpointRunId?: string | null;
  /** Shows the changes beside the chat. */
  onReview: (review: Omit<ChangesReview, "id">) => void;
  /** Write-tool message ids in this turn window (Swift `diffHydrationSources`). */
  hydrationSources?: readonly DiffHydrationSource[];
  /** Which of the run's files are no longer changed. */
  undoneFiles?: ChangesReviewActions["undoneFiles"] | undefined;
}

const NO_SOURCES: readonly DiffHydrationSource[] = [];

function ChangedFileRow({
  mode,
  file,
  first,
  onOpen
}: {
  mode: ThemeMode;
  file: TurnFilesChangedFileView;
  first: boolean;
  onOpen: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <li>
      <button
        type="button"
        className="cx-hover-row"
        onClick={onOpen}
        aria-label={`${file.displayName}, +${file.additions} −${file.deletions}`}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          width: "100%",
          padding: "8px 12px",
          borderTop: !first ? `1px solid ${withAlpha(palette.borderSoft, 0.35)}` : "none",
          cursor: "default",
          textAlign: "start"
        }}
      >
        <FileKindGlyph mode={mode} path={file.path} />
        <span
          style={{
            flex: 1,
            minWidth: 0,
            ...sizeStyle("caption"),
            color: palette.inkSecondary,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {file.displayName}
        </span>
        <DiffStatBadges mode={mode} additions={file.additions} deletions={file.deletions} />
      </button>
    </li>
  );
}

/** A command can change hundreds of files; the review lists them all. @provenance design */
const LISTED_FILES = 8;

function ShowAllRow({ mode, onClick }: { mode: ThemeMode; onClick: () => void }): JSX.Element {
  return (
    <>
      <Divider mode={mode} />
      <button
        type="button"
        className="cx-hover-row"
        onClick={onClick}
        style={{
          width: "100%",
          padding: "8px 12px 8px 40px",
          ...sizeStyle("caption"),
          color: paletteFor(mode).inkMuted,
          cursor: "default",
          textAlign: "start"
        }}
      >
        {uiText("chat.stepDetail.showAll")}
      </button>
    </>
  );
}

export function TurnFilesChangedCard({
  mode,
  summary,
  checkpointRunId = null,
  onReview,
  hydrationSources = NO_SOURCES,
  undoneFiles
}: TurnFilesChangedCardProps): JSX.Element {
  const palette = paletteFor(mode);
  const undone = useUndoneFiles(checkpointRunId);
  const stashed = useStashedFiles(checkpointRunId);
  useLoadUndoneFiles(checkpointRunId, undoneFiles);
  const visible = visibleChangedFiles(summary, undone);
  const listed = visible.length > LISTED_FILES + 1 ? visible.slice(0, LISTED_FILES) : visible;
  const header = filesChangedHeaderTitle(
    visible.length,
    summary.files.length - visible.length,
    summary.files.filter((file) => stashed.has(file.path)).length
  );
  const review = (focus: string | null): void =>
    onReview({ files: summary.files, checkpointRunId, hydrationSources, focus });

  return (
    <div
      style={{
        marginTop: 6,
        borderRadius: radii.panel,
        background: withAlpha(palette.panelBackground, 0.92),
        border: `1px solid ${withAlpha(palette.borderSoft, 0.85)}`,
        overflow: "hidden"
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "10px 12px"
        }}
      >
        <span style={{ ...sizeStyle("caption", "medium"), color: palette.inkMuted }}>{header}</span>
        <span style={{ flex: 1 }} />
        <button
          type="button"
          className="cx-chrome-btn"
          aria-label={uiText("chat.filesChanged.reviewLabel")}
          onClick={() => review(null)}
          style={linkButtonStyle(palette.accent)}
        >
          {uiText("chat.filesChanged.review")}
        </button>
      </div>
      {visible.length > 0 ? (
        <>
          <Divider mode={mode} />
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {listed.map((file, index) => (
              <ChangedFileRow
                key={file.path}
                mode={mode}
                file={file}
                first={index === 0}
                onOpen={() => review(file.path)}
              />
            ))}
          </ul>
          {listed.length < visible.length ? (
            <ShowAllRow mode={mode} onClick={() => review(null)} />
          ) : null}
        </>
      ) : null}
    </div>
  );
}
