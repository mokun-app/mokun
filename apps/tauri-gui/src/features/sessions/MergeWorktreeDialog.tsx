/**
 * "Merge {branch} into {base}?" over `use-worktree-merge.ts`, and its conflict
 * state: the files both sides changed, with the offer to combine them in the
 * chat.
 */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { TextArea } from "../../ui/primitives/TextField.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import type { WorktreeMergeFlow, WorktreeMergeState } from "./use-worktree-merge.js";

// @provenance design
const DIALOG_WIDTH = 460;

function Line({ mode, text }: { mode: ThemeMode; text: string }): JSX.Element {
  return (
    <p style={{ margin: 0, ...sizeStyle("body"), color: paletteFor(mode).inkSecondary }}>{text}</p>
  );
}

function ConflictDialog({
  mode,
  flow,
  state,
  files
}: {
  mode: ThemeMode;
  flow: WorktreeMergeFlow;
  state: WorktreeMergeState;
  files: readonly string[];
}): JSX.Element {
  const first = files[0] ?? "";
  return (
    <Dialog
      mode={mode}
      width={DIALOG_WIDTH}
      title={
        files.length === 1
          ? uiText("sessions.worktree.conflictFile", { file: first })
          : uiText("sessions.worktree.conflictFiles", { count: files.length })
      }
      onClose={flow.close}
      footer={
        <>
          <Button mode={mode} onClick={flow.close}>
            {uiText("sessions.worktree.notNow")}
          </Button>
          <Button mode={mode} variant="primary" onClick={() => void flow.combine()}>
            {uiText("sessions.worktree.combine")}
          </Button>
        </>
      }
    >
      <div style={{ display: "grid", gap: 10 }}>
        {files.length > 1 ? (
          <ul
            style={{
              margin: 0,
              paddingInlineStart: 16,
              ...sizeStyle("bodySmall"),
              color: paletteFor(mode).ink,
              overflowWrap: "anywhere"
            }}
          >
            {files.map((file) => (
              <li key={file}>{file}</li>
            ))}
          </ul>
        ) : null}
        <Line
          mode={mode}
          text={uiText("sessions.worktree.conflictText", { base: state.summary.base })}
        />
      </div>
    </Dialog>
  );
}

export function MergeWorktreeDialog({
  mode,
  flow
}: {
  mode: ThemeMode;
  flow: WorktreeMergeFlow;
}): JSX.Element | null {
  const { state } = flow;
  if (!state) return null;
  if (state.conflict) {
    return <ConflictDialog mode={mode} flow={flow} state={state} files={state.conflict} />;
  }
  const { summary, busy } = state;
  const commits = summary.uncommitted.length > 0;
  return (
    <Dialog
      mode={mode}
      width={DIALOG_WIDTH}
      title={uiText("sessions.worktree.mergeTitle", {
        branch: summary.branch,
        base: summary.base
      })}
      onClose={flow.close}
      dismissible={!busy}
      footer={
        <>
          <Button mode={mode} disabled={busy} onClick={flow.close}>
            {uiText("nav.sessionList.cancel")}
          </Button>
          <Button
            mode={mode}
            variant="primary"
            disabled={busy || (commits && state.message.trim() === "")}
            onClick={() => void flow.confirm()}
          >
            {uiText(
              commits ? "sessions.worktree.commitAndMerge" : "sessions.worktree.mergeConfirm"
            )}
          </Button>
        </>
      }
    >
      <div style={{ display: "grid", gap: 10 }}>
        <Line mode={mode} text={uiText("sessions.worktree.mergeText", { count: summary.files })} />
        {commits ? (
          <>
            <Line
              mode={mode}
              text={uiText("sessions.worktree.commitThem", { count: summary.uncommitted.length })}
            />
            <TextArea
              mode={mode}
              fluid
              rows={3}
              aria-label={uiText("changesReview.messageLabel")}
              placeholder={uiText(
                state.drafting ? "changesReview.writing" : "changesReview.messagePlaceholder"
              )}
              value={state.message}
              disabled={busy}
              onChange={(event) => flow.edit(event.target.value)}
            />
            {state.draftFailed ? (
              <Line mode={mode} text={uiText("changesReview.writeFailed")} />
            ) : null}
          </>
        ) : null}
        {state.error ? <InlineError mode={mode}>{state.error}</InlineError> : null}
      </div>
    </Dialog>
  );
}
