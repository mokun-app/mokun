/**
 * Cursor-style “N Files Changed” card (Swift `TurnFilesChangedCard`): Review
 * and every file open the turn's changes beside the chat.
 */

import { Divider } from "../../ui/primitives/Divider.js";
import type { JSX } from "react";
import type { TurnFilesChangedView } from "../../domain/presentation.js";
import { useUndoneFiles, type ChangesReview } from "../../application/changes-review.js";
import {
  filesChangedHeaderTitle,
  visibleChangedFiles,
  type DiffHydrationSource
} from "../../application/diff-apply-plane.js";
import { paletteFor, radii, withAlpha, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { DiffStatBadges, FileKindGlyph, linkButtonStyle } from "./TurnFilesChangedParts.js";

export interface TurnFilesChangedCardProps {
  mode: ThemeMode;
  summary: TurnFilesChangedView;
  checkpointRunId?: string | null;
  /** Shows the changes beside the chat. */
  onReview: (review: Omit<ChangesReview, "id">) => void;
  /** Write-tool message ids in this turn window (Swift `diffHydrationSources`). */
  hydrationSources?: readonly DiffHydrationSource[];
}

const NO_SOURCES: readonly DiffHydrationSource[] = [];

export function TurnFilesChangedCard({
  mode,
  summary,
  checkpointRunId = null,
  onReview,
  hydrationSources = NO_SOURCES
}: TurnFilesChangedCardProps): JSX.Element {
  const palette = paletteFor(mode);
  const undone = useUndoneFiles(checkpointRunId);
  const visible = visibleChangedFiles(summary, undone);
  const header = filesChangedHeaderTitle(visible.length, summary.files.length - visible.length);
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
            {visible.map((file, index) => (
              <li key={file.path}>
                <button
                  type="button"
                  className="cx-hover-row"
                  onClick={() => review(file.path)}
                  aria-label={`${file.displayName}, +${file.additions} −${file.deletions}`}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    width: "100%",
                    padding: "8px 12px",
                    borderTop:
                      index > 0 ? `1px solid ${withAlpha(palette.borderSoft, 0.35)}` : "none",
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
                  <DiffStatBadges
                    mode={mode}
                    additions={file.additions}
                    deletions={file.deletions}
                  />
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
