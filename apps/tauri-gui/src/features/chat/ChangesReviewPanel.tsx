/**
 * A turn's changes beside the chat (Swift `ChangesReviewPanel`): the summary,
 * an expand-all toggle and the close button, then one collapsible row per file
 * with Undo, Redo and Open, and its diff, whose lines take comments.
 */

import { useEffect, useId, useRef, useState, type JSX } from "react";
import type { ChangesReview } from "../../application/changes-review.js";
import type { TurnFilesChangedFileView } from "../../domain/presentation.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Divider } from "../../ui/primitives/Divider.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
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
  splitChangedPath,
  toggleAllExpanded,
  toggleExpandedPath
} from "./files-review-expansion.js";
import { ToolDiffView } from "./ToolDiffView.js";
import { DiffStatBadges, FileKindGlyph, linkButtonStyle } from "./TurnFilesChangedParts.js";
import {
  useChangesReview,
  type ChangesReviewActions,
  type ChangesReviewModel
} from "./use-changes-review.js";

interface PanelProps {
  mode: ThemeMode;
  chat: string | null;
  review: ChangesReview;
  actions: ChangesReviewActions;
  onClose: () => void;
}

export function ChangesReviewPanel({
  mode,
  chat,
  review,
  actions,
  onClose
}: PanelProps): JSX.Element {
  const { files, focus } = review;
  const model = useChangesReview(review, actions);
  const { undone, failure, hydrating } = model;
  const baseId = useId();
  const listRef = useRef<HTMLDivElement | null>(null);
  const [expanded, setExpanded] = useState(() => new Set(files.map((file) => file.path)));
  const live = files.filter((file) => !undone.has(file.path));
  const livePaths = live.map((file) => file.path);

  useEffect(() => {
    const index = files.findIndex((file) => file.path === focus);
    if (index > 0) listRef.current?.children[index]?.scrollIntoView({ block: "start" });
  }, [files, focus]);

  return (
    <section
      aria-label={uiText("chat.filesChanged.changes")}
      data-changes-review=""
      style={{ flex: 1, minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column" }}
    >
      <PanelHeader
        mode={mode}
        live={live}
        undoneCount={files.length - live.length}
        hydrating={hydrating}
        allOpen={allExpanded(livePaths, expanded)}
        onToggleAll={() => setExpanded(toggleAllExpanded(livePaths, expanded))}
        onClose={onClose}
      />
      <Divider mode={mode} />
      {failure ? (
        <div style={{ padding: "12px 12px 0" }}>
          <InlineError mode={mode}>{failure}</InlineError>
        </div>
      ) : null}
      <div
        ref={listRef}
        className="cx-changes-review"
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          padding: 12,
          display: "flex",
          flexDirection: "column",
          gap: 8
        }}
      >
        {files.map((file, index) => (
          <FileRow
            key={file.path}
            mode={mode}
            chat={chat}
            model={model}
            file={file}
            panelId={`${baseId}-diff-${index}`}
            open={expanded.has(file.path) && !undone.has(file.path)}
            onToggle={() => setExpanded(toggleExpandedPath(expanded, file.path))}
          />
        ))}
      </div>
    </section>
  );
}

function PanelHeader({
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
      <ToolbarButton mode={mode} glyph="x" label={uiText("shell.modal.close")} onClick={onClose} />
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

interface FileRowProps {
  mode: ThemeMode;
  chat: string | null;
  model: ChangesReviewModel;
  file: TurnFilesChangedFileView;
  panelId: string;
  open: boolean;
  onToggle: () => void;
}

function FileRow(props: FileRowProps): JSX.Element {
  const { mode, chat, model, file, panelId, open, onToggle } = props;
  const palette = paletteFor(mode);
  const diff = model.diffs[file.path];
  return (
    <section
      style={{
        flexShrink: 0,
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
          expanded={open}
          disabled={model.undone.has(file.path)}
          onToggle={onToggle}
        />
        <RowActions mode={mode} model={model} file={file} />
      </div>
      <div id={panelId} role="region" aria-label={splitChangedPath(file.path).name} hidden={!open}>
        {open ? (
          <div style={{ padding: "0 12px 12px" }}>
            {diff ? (
              <ToolDiffView mode={mode} diff={diff} commenting={{ chat, path: file.path }} />
            ) : (
              <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
                {uiText(
                  model.hydrating ? "chat.filesChanged.loadingDiffs" : "chat.canvas.noChangesToShow"
                )}
              </span>
            )}
          </div>
        ) : null}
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

function RowActions({
  mode,
  model,
  file
}: Pick<FileRowProps, "mode" | "model" | "file">): JSX.Element {
  const palette = paletteFor(mode);
  const undone = model.undone.has(file.path);
  const pending = model.pendingPath === file.path;
  const moveLabel = undone
    ? uiText(pending ? "changesReview.redoing" : "changesReview.redo")
    : uiText(pending ? "chat.filesChanged.undoing" : "chat.filesChanged.undo");
  return (
    <>
      {undone ? (
        <span style={{ ...sizeStyle("caption", "semibold"), color: palette.inkMuted }}>
          {uiText("chat.filesChanged.undone")}
        </span>
      ) : (
        <>
          <DiffStatBadges mode={mode} additions={file.additions} deletions={file.deletions} />
          <button
            type="button"
            className="cx-chrome-btn"
            onClick={() => model.open(file)}
            style={linkButtonStyle(palette.accent)}
          >
            {uiText("chat.common.open")}
          </button>
        </>
      )}
      {model.canMove ? (
        <button
          type="button"
          className="cx-chrome-btn"
          disabled={model.pendingPath !== null}
          onClick={() => void model.move(file, undone)}
          style={linkButtonStyle(undone ? palette.accent : palette.danger, pending)}
        >
          {moveLabel}
        </button>
      ) : null}
    </>
  );
}
