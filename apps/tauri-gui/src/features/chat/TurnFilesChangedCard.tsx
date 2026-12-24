/**
 * Cursor-style “N Files Changed” card (Swift `TurnFilesChangedCard`) that opens
 * the review sheet. Per-file Undo uses `revertCheckpointFile` — it does not
 * rewind the transcript. Review hydrates deferred hunks via
 * `fetchMessageDetails` (Swift Diff-Apply plane).
 */

import { Divider } from "../../ui/primitives/Divider.js";
import { useEffect, useState, type JSX } from "react";
import type { TurnFilesChangedFileView, TurnFilesChangedView } from "../../domain/presentation.js";
import {
  filesChangedHeaderTitle,
  hydratedDiffsOf,
  type HydrationDetails,
  relativePathForEditor,
  visibleChangedFiles,
  type DiffHydrationSource
} from "../../application/diff-apply-plane.js";
import { paletteFor, radii, withAlpha, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { DiffStatBadges, FileKindGlyph, linkButtonStyle } from "./TurnFilesChangedParts.js";
import { TurnFilesReviewSheet } from "./TurnFilesReviewSheet.js";

export interface TurnFilesChangedActions {
  /** Null: the user kept the file after all. */
  revertFile: (runId: string, path: string) => Promise<boolean | null>;
  openInEditor: (relativePath: string) => void;
  workspaceRoot: string | null;
  /** Loads deferred tool bodies for Review hunks (Swift `fetchMessageDetails`). */
  fetchMessageDetails?: (messageId: string) => Promise<HydrationDetails | null>;
}

export interface TurnFilesChangedCardProps {
  mode: ThemeMode;
  summary: TurnFilesChangedView;
  checkpointRunId?: string | null;
  actions?: TurnFilesChangedActions;
  /** Write-tool message ids in this turn window (Swift `diffHydrationSources`). */
  hydrationSources?: DiffHydrationSource[];
}

export function TurnFilesChangedCard({
  mode,
  summary,
  checkpointRunId = null,
  actions,
  hydrationSources = []
}: TurnFilesChangedCardProps): JSX.Element {
  const palette = paletteFor(mode);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [revertedPaths, setRevertedPaths] = useState<Set<string>>(() => new Set());
  const [pendingPath, setPendingPath] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [hydratedDiffs, setHydratedDiffs] = useState<Record<string, string>>({});
  const [hydrating, setHydrating] = useState(false);

  const visible = visibleChangedFiles(summary, revertedPaths);
  const header = filesChangedHeaderTitle(visible.length, revertedPaths.size);
  const hasCheckpoint = typeof checkpointRunId === "string" && checkpointRunId.length > 0;

  useEffect(() => {
    if (!reviewOpen || !actions?.fetchMessageDetails || hydrationSources.length === 0) return;
    let cancelled = false;
    setHydrating(true);
    void (async () => {
      const filePaths = summary.files.map((file) => file.path);
      const next: Record<string, string> = {};
      for (const source of hydrationSources) {
        if (cancelled) return;
        const details = await actions.fetchMessageDetails?.(source.messageId);
        if (!details) continue;
        for (const { path, diff } of hydratedDiffsOf(details, source.pathHint, filePaths)) {
          next[path] = next[path] ? `${next[path]}\n\n${diff}` : diff;
        }
      }
      if (!cancelled) {
        setHydratedDiffs((prev) => ({ ...prev, ...next }));
        setHydrating(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reviewOpen, actions, hydrationSources, summary.files]);

  const undo = async (file: TurnFilesChangedFileView): Promise<void> => {
    if (!hasCheckpoint || !actions || !checkpointRunId) return;
    setPendingPath(file.path);
    setFailure(null);
    try {
      const ok = await actions.revertFile(checkpointRunId, file.path);
      if (ok) {
        setRevertedPaths((prev) => new Set(prev).add(file.path));
      } else if (ok === false) {
        setFailure(uiText("chat.filesChanged.undoFailed", { name: file.displayName }));
      }
    } catch (err) {
      setFailure(unknownErrorMessage(err));
    } finally {
      setPendingPath(null);
    }
  };

  const openFile = (file: TurnFilesChangedFileView): void => {
    if (!actions) return;
    const relative = relativePathForEditor(file.path, actions.workspaceRoot);
    if (!relative) {
      setFailure(uiText("chat.filesChanged.openFailed"));
      return;
    }
    actions.openInEditor(relative);
  };

  return (
    <>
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
          <span style={{ ...sizeStyle("caption", "medium"), color: palette.inkMuted }}>
            {header}
          </span>
          <span style={{ flex: 1 }} />
          <button
            type="button"
            className="cx-chrome-btn"
            aria-label={uiText("chat.filesChanged.reviewLabel")}
            onClick={() => setReviewOpen(true)}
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
                    onClick={() => setReviewOpen(true)}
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

      {reviewOpen ? (
        <TurnFilesReviewSheet
          mode={mode}
          files={summary.files}
          revertedPaths={revertedPaths}
          pendingPath={pendingPath}
          failure={failure}
          hydratedDiffs={hydratedDiffs}
          hydrating={hydrating}
          canOpen={actions !== undefined}
          canUndo={hasCheckpoint && actions !== undefined}
          onOpen={openFile}
          onUndo={(file) => void undo(file)}
          onClose={() => setReviewOpen(false)}
        />
      ) : null}
    </>
  );
}
