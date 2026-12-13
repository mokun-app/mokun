/**
 * The "Changes" review sheet opened from the files-changed card (Swift
 * `TurnFilesChangedReviewSheet`): a header with the one-line summary, an
 * expand-all toggle and the close button, then one collapsible row per file.
 * Diffs mount only for files that were expanded; the shared `ModalSurface`
 * owns Escape, focus containment and focus return to the opener.
 */

import { useId, useState, type JSX } from "react";
import type { TurnFilesChangedFileView } from "../../domain/presentation.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { ModalDivider, ModalSurface } from "../../ui/primitives/Dialog.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  iconSizes,
  motion,
  paletteFor,
  radii,
  roleStyle,
  sizeStyle,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import {
  allExpanded,
  defaultExpandedPaths,
  splitChangedPath,
  toggleAllExpanded,
  toggleExpandedPath
} from "./files-review-expansion.js";
import {
  DiffStatBadges,
  FileKindGlyph,
  ReviewDiff,
  linkButtonStyle
} from "./TurnFilesChangedParts.js";

export interface TurnFilesReviewSheetProps {
  mode: ThemeMode;
  files: readonly TurnFilesChangedFileView[];
  revertedPaths: ReadonlySet<string>;
  pendingPath: string | null;
  failure: string | null;
  hydratedDiffs: Readonly<Record<string, string>>;
  hydrating: boolean;
  canOpen: boolean;
  canUndo: boolean;
  onOpen: (file: TurnFilesChangedFileView) => void;
  onUndo: (file: TurnFilesChangedFileView) => void;
  onClose: () => void;
}

export function TurnFilesReviewSheet(props: TurnFilesReviewSheetProps): JSX.Element {
  const { mode, files, revertedPaths, failure, hydrating, onClose } = props;
  const baseId = useId();
  const [expanded, setExpanded] = useState(() => defaultExpandedPaths(files.map((f) => f.path)));
  const [mounted, setMounted] = useState(() => new Set(expanded));
  const live = files.filter((file) => !revertedPaths.has(file.path));
  const livePaths = live.map((file) => file.path);
  const everythingOpen = allExpanded(livePaths, expanded);

  const commit = (next: Set<string>): void => {
    setExpanded(next);
    setMounted((prev) => new Set([...prev, ...next]));
  };

  return (
    <ModalSurface
      mode={mode}
      label={uiText("chat.filesChanged.changes")}
      onDismiss={onClose}
      panelStyle={{
        width: "min(760px, calc(100vw - 48px))",
        maxHeight: "calc(100vh - 96px)",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden"
      }}
    >
      <SheetHeader
        mode={mode}
        live={live}
        undoneCount={revertedPaths.size}
        hydrating={hydrating}
        allOpen={everythingOpen}
        onToggleAll={() => commit(toggleAllExpanded(livePaths, expanded))}
        onClose={onClose}
      />
      <ModalDivider mode={mode} />
      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          padding: 16,
          display: "flex",
          flexDirection: "column",
          gap: 8
        }}
      >
        {failure ? <InlineError mode={mode}>{failure}</InlineError> : null}
        {files.map((file, index) => (
          <FileRow
            key={file.path}
            {...props}
            file={file}
            panelId={`${baseId}-diff-${index}`}
            open={expanded.has(file.path)}
            rendered={mounted.has(file.path) || expanded.has(file.path)}
            onToggle={() => commit(toggleExpandedPath(expanded, file.path))}
          />
        ))}
      </div>
    </ModalSurface>
  );
}

function SheetHeader({
  mode,
  live,
  undoneCount,
  hydrating,
  allOpen,
  onToggleAll,
  onClose
}: {
  mode: ThemeMode;
  live: readonly TurnFilesChangedFileView[];
  undoneCount: number;
  hydrating: boolean;
  allOpen: boolean;
  onToggleAll: () => void;
  onClose: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const toggleLabel = uiText(
    allOpen ? "chat.filesChanged.collapseAll" : "chat.filesChanged.expandAll"
  );
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, padding: 16, flexShrink: 0 }}>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <h2 style={{ margin: 0, ...roleStyle("body", "semibold"), color: palette.ink }}>
          {uiText("chat.filesChanged.changes")}
        </h2>
        <SummaryLine mode={mode} live={live} undoneCount={undoneCount} hydrating={hydrating} />
      </div>
      {live.length > 1 ? (
        <ToolbarButton
          mode={mode}
          glyph={allOpen ? "arrows-in" : "arrows-out"}
          label={toggleLabel}
          text={toggleLabel}
          onClick={onToggleAll}
        />
      ) : null}
      <ToolbarButton mode={mode} glyph="x" label={uiText("app.ui.closeDialog")} onClick={onClose} />
    </div>
  );
}

function SummaryLine({
  mode,
  live,
  undoneCount,
  hydrating
}: {
  mode: ThemeMode;
  live: readonly TurnFilesChangedFileView[];
  undoneCount: number;
  hydrating: boolean;
}): JSX.Element {
  const palette = paletteFor(mode);
  const additions = live.reduce((sum, file) => sum + file.additions, 0);
  const deletions = live.reduce((sum, file) => sum + file.deletions, 0);
  const parts = [
    uiText("chat.filesChanged.fileCount", { count: live.length }),
    undoneCount > 0 ? uiText("chat.filesChanged.undoneCount", { count: undoneCount }) : null,
    hydrating ? uiText("chat.filesChanged.loadingDiffs") : null
  ].filter((part): part is NonNullable<typeof part> => part !== null);
  return (
    <span
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 6,
        ...sizeStyle("caption", "medium"),
        color: palette.inkMuted
      }}
    >
      {parts.map((part, index) => (
        <span key={part}>{index > 0 ? `· ${part}` : part}</span>
      ))}
      <DiffStatBadges mode={mode} additions={additions} deletions={deletions} />
    </span>
  );
}

interface FileRowProps extends TurnFilesReviewSheetProps {
  file: TurnFilesChangedFileView;
  panelId: string;
  open: boolean;
  rendered: boolean;
  onToggle: () => void;
}

function FileRow(props: FileRowProps): JSX.Element {
  const { mode, file, panelId, open, rendered, onToggle, hydrating } = props;
  const palette = paletteFor(mode);
  const reverted = props.revertedPaths.has(file.path);
  const pending = props.pendingPath === file.path;
  const { name } = splitChangedPath(file.path);
  const diff = props.hydratedDiffs[file.path];
  return (
    <section
      style={{
        borderRadius: radii.panel,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.8)}`,
        background: palette.panelBackground,
        overflow: "hidden"
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "0 12px 0 0" }}>
        <RowToggle
          mode={mode}
          file={file}
          panelId={panelId}
          expanded={open && !reverted}
          disabled={reverted}
          onToggle={onToggle}
        />
        <RowActions {...props} reverted={reverted} pending={pending} />
      </div>
      <div
        id={panelId}
        role="region"
        aria-label={name}
        style={{
          display: "grid",
          gridTemplateRows: open && !reverted ? "1fr" : "0fr",
          transition: `grid-template-rows ${motion.standard}`
        }}
      >
        <div
          style={{
            minHeight: 0,
            overflow: "hidden",
            visibility: open && !reverted ? "visible" : "hidden",
            transition: `visibility ${motion.standard}`
          }}
        >
          {rendered && !reverted ? (
            <div style={{ padding: "0 12px 12px" }}>
              {diff ? (
                <ReviewDiff mode={mode} diff={diff} maxHeight={null} />
              ) : (
                <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
                  {uiText(
                    hydrating ? "chat.filesChanged.loadingDiffs" : "chat.canvas.noChangesToShow"
                  )}
                </span>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function RowToggle({
  mode,
  file,
  panelId,
  expanded,
  disabled,
  onToggle
}: {
  mode: ThemeMode;
  file: TurnFilesChangedFileView;
  panelId: string;
  expanded: boolean;
  disabled: boolean;
  onToggle: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const { name, directory } = splitChangedPath(file.path);
  return (
    <button
      type="button"
      className="cx-hover-row"
      aria-expanded={expanded}
      aria-controls={panelId}
      disabled={disabled}
      onClick={onToggle}
      title={file.path}
      style={{
        flex: 1,
        minWidth: 0,
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: 12,
        textAlign: "start",
        cursor: "default"
      }}
    >
      <span
        aria-hidden="true"
        style={{
          display: "inline-flex",
          color: palette.inkMuted,
          transform: expanded ? "rotate(90deg)" : "none",
          transition: `transform ${motion.quick}`
        }}
      >
        <PhosphorGlyph id="caret-right" size={iconSizes.control} />
      </span>
      <FileKindGlyph mode={mode} path={file.path} />
      <span
        style={{
          minWidth: 0,
          display: "flex",
          alignItems: "baseline",
          gap: 8,
          textDecoration: disabled ? "line-through" : "none"
        }}
      >
        <span
          style={{
            ...sizeStyle("caption", "semibold"),
            color: disabled ? palette.inkMuted : palette.ink,
            whiteSpace: "nowrap"
          }}
        >
          {name}
        </span>
        {directory ? (
          <span
            style={{
              ...sizeStyle("caption"),
              color: palette.inkMuted,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap"
            }}
          >
            {directory}
          </span>
        ) : null}
      </span>
    </button>
  );
}

function RowActions(props: FileRowProps & { reverted: boolean; pending: boolean }): JSX.Element {
  const { mode, file, reverted, pending, canOpen, canUndo, onOpen, onUndo } = props;
  const palette = paletteFor(mode);
  if (reverted) {
    return (
      <span style={{ ...sizeStyle("caption", "semibold"), color: palette.inkMuted }}>
        {uiText("chat.filesChanged.undone")}
      </span>
    );
  }
  return (
    <>
      <DiffStatBadges mode={mode} additions={file.additions} deletions={file.deletions} />
      {canOpen ? (
        <button
          type="button"
          className="cx-chrome-btn"
          onClick={() => onOpen(file)}
          style={linkButtonStyle(palette.accent)}
        >
          {uiText("chat.common.open")}
        </button>
      ) : null}
      {canUndo ? (
        <button
          type="button"
          className="cx-chrome-btn"
          disabled={pending}
          onClick={() => onUndo(file)}
          style={linkButtonStyle(palette.danger, pending)}
        >
          {pending ? uiText("chat.filesChanged.undoing") : uiText("chat.filesChanged.undo")}
        </button>
      ) : null}
    </>
  );
}
