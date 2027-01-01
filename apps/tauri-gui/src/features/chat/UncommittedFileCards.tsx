/**
 * The uncommitted files as cards (Swift `UncommittedFileCards`): Copy patch, Open, Discard of a
 * file or — for tracked ones — of a single hunk, each asked first. Beside a chat their lines take
 * the same comments as a review's.
 */

import type { JSX } from "react";
import {
  hunkPatchBody,
  type GitDiffFile,
  type WorkspaceChanges
} from "../../application/inspector-store.js";
import { uiText } from "../../i18n/ui-text.js";
import { useConfirmAlert, type ConfirmRequest } from "../../ui/primitives/AlertDialog.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { useTransientFlag } from "../../ui/primitives/use-transient-flag.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { ChangedFileCard } from "./ChangedFileCard.js";
import { ToolDiffView } from "./ToolDiffView.js";
import { DiffStatBadges, linkButtonStyle } from "./TurnFilesChangedParts.js";

export interface UncommittedFileCardsProps {
  mode: ThemeMode;
  changes: WorkspaceChanges;
  isOpen: (path: string) => boolean;
  onToggle: (path: string) => void;
  onOpenFile: (path: string) => void;
  /** The chat the comments go to; absent where none is beside the files. */
  commenting?: { chat: string | null } | undefined;
}

type Ask = (request: ConfirmRequest) => void;

const DISCARD_MESSAGES = {
  file: "inspector.changes.discardFileMessage",
  newFile: "inspector.changes.discardNewFileMessage",
  hunk: "inspector.changes.discardHunkMessage"
} as const;

function discardRequest(
  kind: "file" | "newFile" | "hunk",
  path: string,
  onConfirm: () => void
): ConfirmRequest {
  return {
    actionId: "changes.discard",
    title: uiText("inspector.changes.discardConfirmTitle"),
    message: uiText(DISCARD_MESSAGES[kind], { path }),
    confirmLabel: uiText("inspector.changes.discard"),
    onConfirm
  };
}

export function UncommittedFileCards(props: UncommittedFileCardsProps): JSX.Element {
  const confirm = useConfirmAlert(props.mode);
  return (
    <>
      {props.changes.files.map((file) => (
        <UncommittedCard key={file.id} {...props} file={file} ask={confirm.ask} />
      ))}
      {confirm.element}
    </>
  );
}

function UncommittedCard(
  props: UncommittedFileCardsProps & { file: GitDiffFile; ask: Ask }
): JSX.Element {
  const { mode, file, changes, commenting, ask } = props;
  const hunkControl = file.isUntracked
    ? undefined
    : (index: number) => ({
        kind: "discard" as const,
        label: uiText("inspector.changes.discardHunk", { path: file.path }),
        run: () => {
          const hunk = file.hunks[index];
          if (!hunk) return;
          const body = hunkPatchBody(hunk);
          ask(discardRequest("hunk", file.path, () => changes.discardHunk(file.path, body)));
        }
      });
  return (
    <ChangedFileCard
      mode={mode}
      path={file.path}
      open={props.isOpen(file.path)}
      onToggle={() => props.onToggle(file.path)}
      actions={<UncommittedActions {...props} />}
    >
      {file.hunks.length === 0 ? (
        <span style={{ ...sizeStyle("caption"), color: paletteFor(mode).inkMuted }}>
          {uiText("inspector.changes.noHunksDetail")}
        </span>
      ) : (
        <ToolDiffView
          mode={mode}
          diff={file.patch}
          path={file.path}
          commenting={commenting ? { chat: commenting.chat, path: file.path } : undefined}
          hunkControl={hunkControl}
        />
      )}
    </ChangedFileCard>
  );
}

function UncommittedActions({
  mode,
  file,
  changes,
  onOpenFile,
  ask
}: UncommittedFileCardsProps & { file: GitDiffFile; ask: Ask }): JSX.Element {
  const palette = paletteFor(mode);
  const [copied, flashCopied] = useTransientFlag();
  const copyPatch = (): void => {
    void navigator.clipboard?.writeText(file.patch).then(flashCopied);
  };
  return (
    <>
      <DiffStatBadges mode={mode} additions={file.insertions} deletions={file.deletions} />
      {copied ? (
        <span
          role="status"
          className="cx-fade-in"
          style={{ ...sizeStyle("caption"), color: palette.success }}
        >
          {uiText("inspector.changes.copied")}
        </span>
      ) : null}
      <ToolbarButton
        mode={mode}
        label={uiText("inspector.changes.copyPatch")}
        glyph="copy"
        onClick={copyPatch}
      />
      <button
        type="button"
        className="cx-chrome-btn"
        aria-label={uiText("inspector.changes.openFile", { path: file.path })}
        onClick={() => onOpenFile(file.path)}
        style={linkButtonStyle(palette.accent)}
      >
        {uiText("chat.common.open")}
      </button>
      <button
        type="button"
        className="cx-chrome-btn"
        aria-label={uiText("inspector.changes.discardFileNamed", { path: file.path })}
        title={uiText("inspector.changes.discardFile")}
        onClick={() =>
          ask(
            discardRequest(file.isUntracked ? "newFile" : "file", file.path, () =>
              changes.discardFile(file.path, file.isUntracked)
            )
          )
        }
        style={linkButtonStyle(palette.danger)}
      >
        {uiText("inspector.changes.discard")}
      </button>
    </>
  );
}
