/**
 * Workspace git-changes review — layout replica of `WorkspaceChangesPanel.swift`:
 * a header ("N changed files" / "Git working tree" + refresh icon), then the
 * file list (one line per file: chip, name over folder, +/− counters, badge, chevron) that
 * drills down into one file's detail: a bar with "Changes" back on the left and icon actions
 * (Open, Copy patch, Discard file) on the right, then hunk cards (mono header band, icon discard,
 * tinted diff lines). Hunk patch bodies are built
 * by `hunkPatchBody` for server reverse-apply; hunk discard is offered for
 * tracked files only. Destructive actions ask first in a modal alert. Rows live in
 * `ChangesFileRow.tsx`, the detail column in `ChangesFileDetail.tsx`.
 * Reference: `WorkspaceChangesPanel.swift`.
 */

import { Divider } from "../../ui/primitives/Divider.js";
import type { JSX } from "react";
import { useState } from "react";
import { useTransientFlag } from "../../ui/primitives/use-transient-flag.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import type { GitDiffFile } from "../../application/inspector-store.js";
import {
  fontStacks,
  paletteFor,
  withAlpha,
  type ThemeMode,
  tileSizes,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { Button } from "../../ui/primitives/Button.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { ToolbarButton, ToolbarSeparator } from "../../ui/primitives/ToolbarButton.js";
import { useConfirmAlert, type ConfirmRequest } from "../../ui/primitives/AlertDialog.js";
import { DiffFileRow } from "./ChangesFileRow.js";
import { useArrivals } from "../../ui/primitives/use-arrivals.js";
import { ChangesFileDetail } from "./ChangesFileDetail.js";

export interface FilesPanelProps {
  mode: ThemeMode;
  files: GitDiffFile[];
  error: string | null;
  /** The runtime answered that the folder is no git repository. */
  notRepo?: boolean;
  /** Swift `isLoading` — shown only when the list is still empty. */
  loading?: boolean;
  selectedFileId: string | null;
  onSelectFile: (id: string | null) => void;
  onOpenFile?: (path: string) => void;
  onDiscardFile: (path: string, isUntracked: boolean) => void;
  onDiscardHunk: (path: string, patchBody: string) => void;
  onReload: () => void;
}

function discardRequest(
  kind: "file" | "hunk",
  path: string,
  onConfirm: () => void
): ConfirmRequest {
  return {
    actionId: "changes.discard",
    title: uiText("inspector.changes.discardConfirmTitle"),
    message: uiText(
      kind === "file"
        ? "inspector.changes.discardFileMessage"
        : "inspector.changes.discardHunkMessage",
      { path }
    ),
    confirmLabel: uiText("inspector.changes.discard"),
    onConfirm
  };
}

function DetailBar(props: {
  mode: ThemeMode;
  file: GitDiffFile;
  copied: boolean;
  onBack: () => void;
  onOpen: (() => void) | undefined;
  onCopyPatch: () => void;
  onDiscard: () => void;
}): JSX.Element {
  const { mode } = props;
  const palette = paletteFor(mode);
  return (
    <div
      style={{ display: "flex", alignItems: "center", gap: 4, padding: "6px 10px", flexShrink: 0 }}
    >
      <Button
        mode={mode}
        variant="ghost"
        size="compact"
        aria-label={uiText("inspector.changes.backTooltip")}
        title={uiText("inspector.changes.backTooltip")}
        onClick={props.onBack}
        style={{ color: palette.accent }}
      >
        <PhosphorGlyph id="caret-left" size={iconSizes.tiny} />
        {uiText("inspector.changes.back")}
      </Button>
      <span style={{ flex: 1 }} />
      {props.copied ? (
        <span
          role="status"
          className="cx-fade-in"
          style={{ ...sizeStyle("caption"), color: palette.success }}
        >
          {uiText("inspector.changes.copied")}
        </span>
      ) : null}
      {props.onOpen ? (
        <ToolbarButton
          mode={mode}
          label={uiText("inspector.changes.openFile", { path: props.file.path })}
          glyph="arrow-square-out"
          onClick={props.onOpen}
        />
      ) : null}
      <ToolbarButton
        mode={mode}
        label={uiText("inspector.changes.copyPatch")}
        glyph="copy"
        onClick={props.onCopyPatch}
      />
      <ToolbarSeparator mode={mode} />
      <ToolbarButton
        mode={mode}
        label={uiText("inspector.changes.discardFileNamed", { path: props.file.path })}
        glyph="trash"
        style={{ color: palette.danger }}
        onClick={props.onDiscard}
      />
    </div>
  );
}

/** "N changed files", their summed +/− and the refresh button. */
function ChangesHeader(props: {
  mode: ThemeMode;
  files: GitDiffFile[];
  canReload: boolean;
  loading: boolean;
  onReload: () => void;
}): JSX.Element {
  const { mode, files } = props;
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
        {files.length > 0 ? (
          <span
            style={{
              display: "flex",
              gap: 6,
              fontFamily: fontStacks.mono,
              ...sizeStyle("badge", "semibold")
            }}
          >
            <span style={{ color: withAlpha(palette.success, 0.85) }}>
              +{files.reduce((sum, file) => sum + file.insertions, 0)}
            </span>
            <span style={{ color: withAlpha(palette.danger, 0.82) }}>
              −{files.reduce((sum, file) => sum + file.deletions, 0)}
            </span>
          </span>
        ) : null}
        {props.canReload ? (
          <ToolbarButton
            mode={mode}
            {...uiAction("page.reload")}
            title={uiText("inspector.changes.reloadTooltip")}
            size={tileSizes.md}
            disabled={props.loading}
            onClick={props.onReload}
          />
        ) : null}
      </div>
      <Divider mode={mode} strength="section" />
    </>
  );
}

const FILE_ITEM = "cx-file-item";
const ENTERING_ITEM = "cx-row-in cx-file-item";

export function FilesPanel({
  mode,
  files,
  error,
  notRepo = false,
  loading = false,
  selectedFileId,
  onSelectFile,
  onOpenFile,
  onDiscardFile,
  onDiscardHunk,
  onReload
}: FilesPanelProps): JSX.Element {
  const confirm = useConfirmAlert(mode);
  const [clickedId, setClickedId] = useState<string | null>(null);
  const [copied, flashCopied] = useTransientFlag();

  const selected = files.find((file) => file.id === (selectedFileId ?? clickedId)) ?? null;
  const arrived = useArrivals(files.map((file) => file.id));

  const copyPatch = (file: GitDiffFile): void => {
    void navigator.clipboard?.writeText(file.patch).then(() => {
      flashCopied();
    });
  };

  const header =
    files.length === 0 && !loading ? null : (
      <ChangesHeader
        mode={mode}
        files={files}
        canReload={error === null && !notRepo}
        loading={loading}
        onReload={onReload}
      />
    );

  if (loading && files.length === 0) {
    return (
      <div style={{ display: "flex", flexDirection: "column", minHeight: 0, height: "100%" }}>
        {header}
        <EmptyState mode={mode} glyph="circle-notch" text={uiText("inspector.changes.checking")} />
      </div>
    );
  }

  if ((error !== null || notRepo) && files.length === 0) {
    return (
      <div style={{ display: "flex", flexDirection: "column", minHeight: 0, height: "100%" }}>
        {header}
        <EmptyState
          mode={mode}
          glyph="warning"
          text={uiText(notRepo ? "inspector.slot.noRepo" : "inspector.changes.unavailable")}
          role="alert"
          action={
            <Button mode={mode} variant="secondary" size="compact" onClick={onReload}>
              {uiText("inspector.changes.tryAgain")}
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: 0, height: "100%" }}>
      {header}

      {files.length === 0 ? (
        <EmptyState mode={mode} glyph="seal-check" text={uiText("inspector.changes.cleanDetail")} />
      ) : selected ? (
        /* Detail (Swift `detail(for:)`): back bar, then the file's diff at the inspector width. */
        <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
          <DetailBar
            mode={mode}
            file={selected}
            copied={copied}
            onBack={() => {
              setClickedId(null);
              onSelectFile(null);
            }}
            onOpen={onOpenFile ? () => onOpenFile(selected.path) : undefined}
            onCopyPatch={() => copyPatch(selected)}
            onDiscard={() =>
              confirm.ask(
                discardRequest("file", selected.path, () =>
                  onDiscardFile(selected.path, selected.isUntracked)
                )
              )
            }
          />
          <Divider mode={mode} strength="section" />
          <div style={{ flex: 1, minWidth: 0, minHeight: 0, overflow: "auto", padding: 14 }}>
            <ChangesFileDetail
              mode={mode}
              selected={selected}
              onDiscardHunk={(path, patchBody) =>
                confirm.ask(discardRequest("hunk", path, () => onDiscardHunk(path, patchBody)))
              }
            />
          </div>
        </div>
      ) : (
        <ul
          aria-label={uiText("inspector.changes.files")}
          style={{
            listStyle: "none",
            margin: 0,
            padding: 10,
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: 4
          }}
        >
          {files.map((file) => (
            <li key={file.id} className={arrived.has(file.id) ? ENTERING_ITEM : FILE_ITEM}>
              <DiffFileRow
                mode={mode}
                file={file}
                isSelected={false}
                onSelect={() => {
                  setClickedId(file.id);
                  onSelectFile(file.id);
                }}
              />
            </li>
          ))}
        </ul>
      )}
      {confirm.element}
    </div>
  );
}
