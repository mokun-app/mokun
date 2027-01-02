/**
 * What every view of the uncommitted files shares (Swift `WorkspaceChangesHeader` /
 * `WorkspaceChangesContent`): the count with refresh, and what stands in while there are no files.
 */

import { useEffect, type JSX, type ReactNode } from "react";
import type { WorkspaceChanges } from "../../application/inspector-store.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { Button } from "../../ui/primitives/Button.js";
import { Divider } from "../../ui/primitives/Divider.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { paletteFor, sizeStyle, tileSizes, type ThemeMode } from "../../ui/theme/tokens.js";
import { DiffStatBadges } from "../chat/TurnFilesChangedParts.js";

/** Keeps the shared list current while the caller shows it. */
export function useFollowChanges(
  changes: WorkspaceChanges,
  scope: "chat" | "project" = "chat"
): void {
  const { follow } = changes;
  useEffect(() => follow(scope), [follow, scope]);
}

/** Summed added and removed lines. */
export function changeTotals(files: WorkspaceChanges["files"]): {
  additions: number;
  deletions: number;
} {
  return {
    additions: files.reduce((sum, file) => sum + file.insertions, 0),
    deletions: files.reduce((sum, file) => sum + file.deletions, 0)
  };
}

/** "N changed files", their summed +/−, the way to the commits and the refresh button. */
export function UncommittedFilesHeader({
  mode,
  changes,
  onShowCommits
}: {
  mode: ThemeMode;
  changes: WorkspaceChanges;
  /** Absent where no changes column stands beside the list. */
  onShowCommits?: () => void;
}): JSX.Element | null {
  const { files, loading } = changes;
  const readable = changes.error === null && !changes.notRepo;
  if (files.length === 0 && !loading && !(readable && onShowCommits)) return null;
  const palette = paletteFor(mode);
  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: 14 }}>
        <span
          style={{
            ...sizeStyle("bodySmall", "semibold"),
            color: palette.ink,
            flex: 1,
            minWidth: 0
          }}
        >
          {files.length > 0 ? uiText("inspector.changes.count", { count: files.length }) : null}
        </span>
        <DiffStatBadges mode={mode} {...changeTotals(files)} />
        {readable && onShowCommits ? (
          <Button
            mode={mode}
            variant="ghost"
            size="compact"
            title={uiText("commitHistory.tabTip")}
            onClick={onShowCommits}
          >
            {uiText("commitHistory.tab")}
          </Button>
        ) : null}
        {readable ? (
          <ToolbarButton
            mode={mode}
            {...uiAction("page.reload")}
            title={uiText("inspector.changes.reloadTooltip")}
            size={tileSizes.md}
            disabled={loading}
            onClick={changes.reload}
          />
        ) : null}
      </div>
      <Divider mode={mode} strength="section" />
    </>
  );
}

/** The files, or what stands in for them while there are none to show. */
export function WorkspaceChangesContent({
  mode,
  changes,
  children
}: {
  mode: ThemeMode;
  changes: WorkspaceChanges;
  children: ReactNode;
}): JSX.Element {
  if (changes.files.length > 0) return <>{children}</>;
  if (changes.loading) {
    return (
      <EmptyState mode={mode} glyph="circle-notch" text={uiText("inspector.changes.checking")} />
    );
  }
  if (changes.error !== null || changes.notRepo) {
    return (
      <EmptyState
        mode={mode}
        glyph="warning"
        text={uiText(changes.notRepo ? "inspector.slot.noRepo" : "inspector.changes.unavailable")}
        role="alert"
        action={
          <Button mode={mode} variant="secondary" size="compact" onClick={changes.reload}>
            {uiText("inspector.changes.tryAgain")}
          </Button>
        }
      />
    );
  }
  return (
    <EmptyState
      mode={mode}
      glyph="seal-check"
      {...(changes.stashes > 0
        ? {
            title: uiText("inspector.changes.cleanDetail"),
            text: uiText("inspector.changes.stashes", { count: changes.stashes })
          }
        : { text: uiText("inspector.changes.cleanDetail") })}
    />
  );
}
